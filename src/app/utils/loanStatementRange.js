import { buildLoanStatement } from "./loanStatement.js";
import { money } from "./finance.js";

function calendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

export function statementRange(range = {}) {
  const start = String(range.start || "").trim();
  const end = String(range.end || "").trim();
  const error = (start && !calendarDate(start)) || (end && !calendarDate(end)) ? "invalidStatementDate" : start && end && start > end ? "statementDateOrder" : "";
  return { start, end, active: Boolean(start || end), error };
}

// Plain dates stay calendar dates. Timestamped entries are compared in the
// shop's timezone, including a sale near midnight on the end date.
export function statementDateKey(value) {
  if (!value) return "";
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return calendarDate(text);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (local) return calendarDate(`${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`);
  if (!(value instanceof Date) && !/^\d{4}-\d{2}-\d{2}T/.test(text)) return "";
  if (!(value instanceof Date) && !calendarDate(text.slice(0, 10))) return "";
  const date = value instanceof Date ? value : new Date(text);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function includes(date, range) { return Boolean(date) && (!range.start || date >= range.start) && (!range.end || date <= range.end); }

export function filterLoanHistory(entries = [], input = {}) {
  const range = statementRange(input);
  if (range.error) throw new RangeError(range.error);
  return range.active ? entries.filter(entry => includes(statementDateKey(entry.date), range)) : entries;
}

export function currentLoanBalance(customer) {
  const balance = Number(customer?.remainingLoan);
  return Number.isFinite(balance) ? money(Math.max(0, balance)) : 0;
}

export function buildLoanStatementView(customer, input = {}) {
  const range = statementRange(input);
  if (range.error) throw new RangeError(range.error);
  const full = buildLoanStatement(customer);
  const currentBalance = currentLoanBalance(customer);
  if (!range.active) return { ...full, ...range, opening: 0, currentBalance, filtered: false, estimated: false, undatedRows: 0 };

  const dated = full.rows.filter(row => row.key !== "reconciliation").map((row, index) => ({ ...row, date: statementDateKey(row.date), order: index }));
  const undatedRows = dated.filter(row => !row.date).length;
  const recordedBalance = dated.reduce((sum, row) => money(sum + row.movement), 0);
  const reconciled = Math.abs(money(currentBalance - recordedBalance)) < 0.01;
  // A dated statement is an effective-date view. The unfiltered statement and
  // reminder replay retain their existing posting order for backdated entries.
  dated.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  const opening = range.start ? dated.filter(row => row.date && row.date < range.start).reduce((sum, row) => money(sum + row.movement), 0) : 0;
  const totals = { purchased: 0, loanGiven: 0, paid: 0, returned: 0, bills: 0 };
  let balance = opening;
  const rows = dated.filter(row => includes(row.date, range)).map(row => {
    balance = money(balance + row.movement);
    if (row.billTotal != null) { totals.purchased = money(totals.purchased + row.billTotal); totals.bills++; }
    else if (row.movement > 0) totals.loanGiven = money(totals.loanGiven + row.movement);
    else if (row.label === "Return") totals.returned = money(totals.returned - row.movement);
    else totals.paid = money(totals.paid - row.movement);
    return { ...row, balance };
  });
  return { ...range, rows, totals, opening, closing: balance, currentBalance, filtered: true, reconciled, undatedRows, estimated: !reconciled || undatedRows > 0 };
}
