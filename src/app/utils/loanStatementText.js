import { buildLoanStatementView, currentLoanBalance } from "./loanStatementRange.js";
import { makeTr } from "./tr.js";
import { shortDate, signedMoney } from "./loanStatement.js";

const money = value => (Number(value) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

export function loanStatementRowLabel(row, t) {
  const tr = makeTr(t);
  if (row.label?.startsWith("Bill #")) return `${tr("bill", "Bill")} #${row.label.slice(6)}`;
  if (row.label === "Paid on bill") return tr("paidOnBill", "Paid on bill");
  if (row.label === "Loan given") return tr("loanGiven", "Loan given");
  if (row.label === "Return") return tr("returnLabel", "Return");
  if (row.label === "Adjustment") return tr("statementAdjustment", "Adjustment");
  const payment = /^Payment(?: \((.+)\))?$/.exec(row.label || "");
  if (payment) return `${tr("payment", "Payment")}${payment[1] ? ` (${tr(payment[1], payment[1])})` : ""}`;
  return row.label || "";
}

export function loanStatementMessage({ customer, storeInfo, t, dateRange = {}, balanceOnly = false, now = new Date() }) {
  const tr = makeTr(t);
  const title = balanceOnly ? tr("currentBalanceSlip", "Current Balance") : tr("loanStatement", "Loan Statement");
  const lines = [storeInfo?.name, `${title} — ${customer?.name || ""}`, `${tr("statementDate", "Statement Date")}: ${now.toLocaleDateString("en-PK")}`];
  if (balanceOnly) {
    lines.push(`${tr("currentRemainingAmount", "Current remaining amount")}: PKR ${money(currentLoanBalance(customer))}`);
  } else {
    const view = buildLoanStatementView(customer, dateRange);
    if (view.filtered) {
      lines.push(`${tr("statementPeriod", "Period")}: ${view.start || tr("beginning", "Beginning")} — ${view.end || tr("latest", "Latest")}`);
      lines.push(`${tr(view.estimated ? "recordedOpeningBalance" : "openingBalance", "Opening balance")}: PKR ${money(view.opening)}`);
    }
    lines.push("", tr("accountHistory", "Account History"));
    if (!view.rows.length) lines.push(tr(view.filtered ? "noHistoryInRange" : "noLoanHistory", "No account history in this period."));
    for (const row of view.rows) {
      lines.push(`${shortDate(row.date)} · ${loanStatementRowLabel(row, t)}`);
      lines.push(`${tr("amount", "Amount")}: ${signedMoney(row.movement)} PKR · ${tr("balance", "Balance")}: PKR ${money(row.balance)}`);
      if (row.detail) lines.push(String(row.detail));
    }
    lines.push("");
    if (view.totals.purchased > 0) lines.push(`${tr("totalPurchased", "Total Purchased")}: PKR ${money(view.totals.purchased)}`);
    if (view.totals.loanGiven > 0) lines.push(`${tr("loanGiven", "Loan Given")}: PKR ${money(view.totals.loanGiven)}`);
    if (view.totals.returned > 0) lines.push(`${tr("returnLabel", "Return")}: PKR ${money(view.totals.returned)}`);
    lines.push(`${tr("totalPaid", "Total Paid")}: PKR ${money(view.totals.paid)}`);
    if (view.filtered) lines.push(`${tr(view.estimated ? "recordedClosingBalance" : "closingBalance", "Closing balance")}: PKR ${money(view.closing)}`);
    lines.push(`${tr("currentRemainingAmount", "Current remaining amount")}: PKR ${money(view.currentBalance)}`);
    if (view.filtered && view.estimated) lines.push(tr("datedStatementEstimate", "Some older entries have no usable date or need a balance adjustment. Filtered balances use dated history only; the current remaining amount is shown separately."));
  }
  if (customer?.loanDueDate && currentLoanBalance(customer) > 0) lines.push(`${tr("dueDate", "Due Date")}: ${customer.loanDueDate}`);
  return lines.filter(line => line != null).join("\n");
}

// The owner reviews one immutable statement before handing it to WhatsApp.
// Keep image/PDF and text on the same account/date snapshot if live records
// change while the share sheet is open.
export function prepareLoanStatementShare({ customer, storeInfo, printerSettings, dateRange = {}, isRTL = false, t, now = new Date() }) {
  const snapshot = {
    customer: { ...customer, bills: (customer?.bills || []).map(entry => ({ ...entry })) },
    storeInfo: { ...storeInfo },
    printerSettings: { ...printerSettings },
    dateRange: { ...dateRange },
    isRTL,
    statementDate: now.toLocaleDateString("en-PK")
  };
  return { snapshot, message: loanStatementMessage({ ...snapshot, t, now }) };
}
