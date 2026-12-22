import test from "node:test";
import assert from "node:assert/strict";
import { buildLoanReminders, getLoanCycleStart, getLoanStatus, loanDueDateFrom, reminderDayKey, shopDateKey } from "../src/app/utils/loanReminders.js";

const loan = (date, amount = 100) => ({ id: `loan-${date}`, date, type: "Manual Loan", total: amount, paid: 0, remaining: amount });
const customer = (overrides = {}) => ({ id: "ALI", name: "Ali", remainingLoan: 100, loanDueDate: "2026-10-31", bills: [loan("2026-10-01")], ...overrides });

test("saved loan deadlines still use 30 calendar days across month, year and leap boundaries", () => {
  assert.equal(loanDueDateFrom("2026-10-01"), "2026-10-31");
  assert.equal(loanDueDateFrom("2026-12-15"), "2027-01-14");
  assert.equal(loanDueDateFrom("2028-02-01"), "2028-03-02");
});

test("reminders start after 7 days and the daily follow-up includes everyone at 21+ days", () => {
  for (const [day, group, needsReminder, overdue] of [[0,"recent",false,false],[6,"recent",false,false],[7,"week1",true,false],[13,"week1",true,false],[14,"week2",true,false],[20,"week2",true,false],[21,"week3",true,true],[27,"week3",true,true],[28,"week4",true,true],[30,"week4",true,true],[60,"week4",true,true]]) {
    const today = new Date(Date.UTC(2026, 9, 1 + day)).toISOString().slice(0,10);
    const status = getLoanStatus(customer(), today);
    assert.equal(status.ageDays, day);
    assert.equal(status.group, group, today);
    assert.equal(status.needsReminder, needsReminder, today);
    assert.equal(status.overdue, overdue, today);
    assert.equal(status.weeksLate, Math.floor(day / 7));
  }
});

test("any partial repayment restarts the reminder clock, even with an old due date", () => {
  const c = customer({ remainingLoan: 125, bills: [
    { id:"extra", type:"Loan Added", date:"2026-10-20", amountAdded:50 },
    { id:"pay", type:"Payment", date:"2026-10-15", paid:25 },
    loan("2026-10-01")
  ] });
  assert.deepEqual(getLoanCycleStart(c), { date:"2026-10-15", estimated:false });
  assert.equal(getLoanStatus(c, "2026-10-21").needsReminder, false);
  assert.equal(getLoanStatus(c, "2026-10-22").group, "week1");
  assert.equal(getLoanStatus(c, "2026-10-31").ageDays, 16);
  assert.equal(getLoanStatus(c, "2026-10-31").overdue, false);
});

test("each successive repayment restarts the clock from its recorded date", () => {
  const c = customer({remainingLoan:50,bills:[
    {id:"pay2",type:"Payment",date:"2026-10-25",paid:25},
    {id:"pay1",type:"Payment",date:"2026-10-15",paid:25},loan("2026-10-01")
  ]});
  assert.equal(getLoanCycleStart(c).date,"2026-10-25");
  assert.equal(getLoanStatus(c,"2026-10-26").ageDays,1);
});

test("additional unpaid loans do not postpone a reminder", () => {
  const c=customer({remainingLoan:150,bills:[{type:"Loan Added",date:"2026-10-20",amountAdded:50},loan("2026-10-01")]});
  assert.equal(getLoanCycleStart(c).date,"2026-10-01");
});

test("a full repayment or return closes the cycle before a new loan", () => {
  for (const clear of [{ type:"Payment", paid:100 },{ type:"Payment", paid:200, previousLoan:100, newLoan:0 },{ type:"Return", loanAdjustment:100 }]) {
    const c = customer({ bills:[loan("2026-10-25"), { ...clear, date:"2026-10-20" }, loan("2026-10-01")] });
    assert.equal(getLoanCycleStart(c).date, "2026-10-25");
    assert.equal(getLoanStatus(c, "2026-10-26").ageDays, 1);
  }
});

test("a partial return changes the balance without counting as a repayment", () => {
  const c=customer({remainingLoan:75,bills:[{type:"Return",date:"2026-10-20",loanAdjustment:25},loan("2026-10-01")]});
  assert.equal(getLoanCycleStart(c).date,"2026-10-01");
});

test("payments on sale bills restart the clock without double charging the old balance", () => {
  const c = customer({ remainingLoan:150, bills:[
    { id:"bill2", date:"2026-10-20", total:300, previousBalance:100, remaining:150, paid:150 },
    { id:"bill1", date:"2026-10-01", total:200, previousBalance:0, remaining:100, paid:100 }
  ] });
  assert.deepEqual(getLoanCycleStart(c),{date:"2026-10-20",estimated:false});
  assert.equal(getLoanStatus(c,"2026-10-31").ageDays,11);
});

test("deleted payments no longer reset reminders; zero or deleted accounts are excluded", () => {
  const c = customer({ bills:[{type:"Payment",paid:50,date:"2026-10-25",deletedAt:"2026-10-26"},loan("2026-10-01")] });
  assert.equal(getLoanCycleStart(c).date,"2026-10-01");
  assert.equal(buildLoanReminders([customer({remainingLoan:0}),customer({deletedAt:"2026-10-01"})],"2026-11-20").length,0);
});

test("corrected payments use their current amount and backdated posting date", () => {
  const c=customer({remainingLoan:50,bills:[{type:"Payment",paid:50,date:"2026-10-10",edits:[{at:"2026-10-25",from:25,to:50}]},loan("2026-10-01")]});
  assert.equal(getLoanStatus(c,"2026-10-26").ageDays,16);
});

test("legacy history-free accounts use creation date as an estimate, never their due date", () => {
  const c = customer({ bills:[],createdAt:"2026-10-01T08:00:00Z",loanDueDate:"2026-12-31" });
  assert.deepEqual(getLoanCycleStart(c),{date:"2026-10-01",estimated:true});
  assert.equal(getLoanStatus(c,"2026-11-01").ageDays,31);
  assert.equal(getLoanStatus(customer({bills:[]}),"2026-11-01"),null);
});

test("due-date edits never change reminder age, group or reviewed key", () => {
  const a=getLoanStatus(customer({loanDueDate:"2026-10-02"}),"2026-10-20");
  const b=getLoanStatus(customer({loanDueDate:"2027-01-01"}),"2026-10-20");
  for(const field of ["ageDays","group","key","overdue"]) assert.equal(a[field],b[field]);
  assert.equal(getLoanStatus(customer(),"2026-02-30"),null);
  assert.equal(getLoanStatus(customer(),"garbage"),null);
  assert.equal(getLoanStatus(customer(),"2026-09-30").ageDays,0);
});

test("reviewed reminders return each week and after a new repayment cycle", () => {
  const first=getLoanStatus(customer(),"2026-10-08");
  assert.equal(first.key,getLoanStatus(customer(),"2026-10-14").key);
  assert.notEqual(first.key,getLoanStatus(customer(),"2026-10-15").key);
  const paid=customer({remainingLoan:75,bills:[{type:"Payment",paid:25,date:"2026-10-15"},loan("2026-10-01")]});
  assert.notEqual(first.key,getLoanStatus(paid,"2026-10-22").key);
  assert.notEqual(getLoanStatus(customer(),"2026-10-29").key,getLoanStatus(customer(),"2026-11-05").key);
});

test("calendar age follows Pakistan midnight; the daily popup resets at 1 AM PKT", () => {
  assert.equal(shopDateKey(new Date("2026-10-25T18:59:59Z")),"2026-10-25");
  assert.equal(shopDateKey(new Date("2026-10-25T19:00:00Z")),"2026-10-26");
  assert.equal(reminderDayKey(new Date("2026-10-25T19:00:00Z")),"2026-10-25");
  assert.equal(reminderDayKey(new Date("2026-10-25T19:59:59Z")),"2026-10-25");
  assert.equal(reminderDayKey(new Date("2026-10-25T20:00:00Z")),"2026-10-26");
  assert.equal(reminderDayKey(new Date("2026-12-31T19:59:59Z")),"2026-12-31");
  assert.equal(reminderDayKey(new Date("2026-12-31T20:00:00Z")),"2027-01-01");
});

test("longest unpaid accounts sort first regardless of custom due dates", () => {
  const result=buildLoanReminders([
    customer({ id:"weekly",loanDueDate:"2026-01-01",bills:[loan("2026-10-19")] }),
    customer({ id:"late",loanDueDate:"2027-01-01",bills:[loan("2026-09-20")] }),
    customer({ id:"oldest",bills:[loan("2026-09-01")] })
  ],"2026-10-26");
  assert.deepEqual(result.map((r)=>r.customer.id),["oldest","late","weekly"]);
});

test("incomplete history uses known activity as an estimate without a due-date fallback", () => {
  const c = customer({remainingLoan:100,loanDueDate:"2026-11-24",bills:[loan("2026-10-25"),loan("2026-01-01")]});
  assert.deepEqual(getLoanCycleStart(c),{date:"2026-01-01",estimated:true});
});
