import { buildLoanStatementView, currentLoanBalance } from "./loanStatementRange.js";
import { makeTr } from "./tr.js";

const money = value => (Number(value) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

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
