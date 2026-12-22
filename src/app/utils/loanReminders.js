import { buildLoanStatement } from "./loanStatement.js";

export const LOAN_TERM_DAYS = 30;
export const DAILY_LOAN_REMINDER_DAYS = 21;
const DAY_MS = 86400000;

// Compare calendar dates in the shop's timezone, without DST or time-of-day drift.
export function shopDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const part = (type) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

// The reminder day runs from 01:00 PKT until 00:59:59 PKT the next morning.
export function reminderDayKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return shopDateKey(new Date(date.getTime() - 60 * 60 * 1000));
}

function dayNumber(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms / DAY_MS : null;
}
function dateForDay(day) { return new Date(day * DAY_MS).toISOString().slice(0, 10); }

export function loanDueDateFrom(start = shopDateKey()) {
  const day = dayNumber(start);
  return dateForDay((day ?? dayNumber(shopDateKey())) + LOAN_TERM_DAYS);
}

export function getLoanCycleStart(customer) {
  if (!(Number(customer?.remainingLoan) > 0)) return null;
  // Replay in posting order, including corrections/deletions. Any actual
  // repayment restarts the reminder clock; adding more credit does not.
  const statement = buildLoanStatement(customer);
  let start = null;
  let balance = 0;
  for (const row of statement.rows) {
    if (row.key === "reconciliation") continue;
    if (row.movement > 0 && !start && dayNumber(row.date) !== null) start = row.date;
    balance = Math.max(0, balance + row.movement);
    if (balance <= 0.005) start = null;
    else if (row.movement < 0 && row.label !== "Return" && dayNumber(row.date) !== null) start = row.date;
  }
  if (start) return { date: start, estimated: !statement.reconciled };
  // Never infer reminder age from a due date. Legacy accounts with no dated
  // history can only use their creation date as an explicitly marked estimate.
  const created = customer?.createdAt?.toDate?.() ?? customer?.createdAt;
  const createdDate = created ? shopDateKey(created) : "";
  return dayNumber(createdDate) === null ? null : { date: createdDate, estimated: true };
}

export function getLoanStatus(customer, today = shopDateKey()) {
  if (!(Number(customer?.remainingLoan) > 0) || customer.deletedAt) return null;
  const start = getLoanCycleStart(customer);
  const todayDay = dayNumber(today);
  if (!start || todayDay === null) return null;
  const ageDays = Math.max(0, todayDay - dayNumber(start.date));
  const dueDate = dayNumber(customer.loanDueDate) !== null ? customer.loanDueDate : loanDueDateFrom(start.date);
  const overdue = ageDays >= DAILY_LOAN_REMINDER_DAYS;
  const daysLate = ageDays;
  const weeksLate = Math.floor(ageDays / 7);
  const week = Math.min(4, Math.floor(ageDays / 7));
  const group = week > 0 ? `week${week}` : "recent";
  const stage = `week-${weeksLate}`;
  return {
    customer, startDate: start.date, estimated: start.estimated, dueDate, ageDays,
    overdue, daysLate, weeksLate, group,
    needsReminder: overdue || ageDays >= 7,
    // Due-date edits cannot dismiss or resurrect a repayment reminder.
    key: `${customer.id}:${start.date}:${stage}`
  };
}

export function buildLoanReminders(customers, today = shopDateKey()) {
  return customers.map((customer) => getLoanStatus(customer, today))
    .filter((status) => status?.needsReminder)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.daysLate - a.daysLate || b.ageDays - a.ageDays || Number(b.customer.remainingLoan) - Number(a.customer.remainingLoan));
}
