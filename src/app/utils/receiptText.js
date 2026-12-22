export function receiptText({ receipt, storeInfo, printerSettings = {}, tr = (_key, fallback) => fallback }) {
  const money = (value) => Number(value || 0).toLocaleString("en-PK");
  const bill = receipt.billNumber ?? receipt.id;
  const lines = [
    storeInfo.name,
    `${tr("billNo", "Bill No")} #${bill}`,
    `${tr("date", "Date")}: ${receipt.displayDate || receipt.date}${receipt.displayTime ? ` ${receipt.displayTime}` : ""}`,
    `${tr("customer", "Customer")}: ${receipt.customerName || tr("walkIn", "Walk-in Customer")}`
  ];
  for (const [index, item] of (receipt.items || []).entries()) {
    const quantity = item.measureLabel || `${item.qty} ${item.unitLabel || item.unit || ""}`.trim();
    lines.push(`${index + 1}. ${item.name} — ${quantity} × PKR ${money(item.price)} = PKR ${money(Number(item.qty) * Number(item.price))}`);
  }
  if (receipt.remainingItems?.length) {
    lines.push(tr("remainingItems", "Remaining items"));
    lines.push(tr("remainingItemsHint", "Reference prices only; excluded from bill total"));
    for (const item of receipt.remainingItems) {
      lines.push(`${item.name} — ${item.qty} ${item.unit || ""}${item.price == null ? "" : ` · PKR ${money(item.price)} / ${item.unit || "unit"}`}`.trim());
    }
  }
  lines.push(`${tr("subtotal", "Subtotal")}: PKR ${money(receipt.subtotal)}`);
  if (Number(receipt.discount) > 0) lines.push(`${tr("discount", "Discount")}: -PKR ${money(receipt.discount)}`);
  if (Number(receipt.tax) > 0) lines.push(`${tr("tax", "Tax")}: PKR ${money(receipt.tax)}`);
  if (receipt.expenses?.length) {
    for (const expense of receipt.expenses) lines.push(`${expense.label || tr("expenses", "Expenses")}: PKR ${money(expense.amount)}`);
  } else if (Number(receipt.expense) > 0) {
    lines.push(`${receipt.expenseLabel || tr("expenses", "Expenses")}: PKR ${money(receipt.expense)}`);
  }
  if (Number(receipt.previousBalance) > 0) lines.push(`${tr("previousLoan", "Previous Loan")}: PKR ${money(receipt.previousBalance)}`);
  lines.push(`${tr("grandTotal", "Grand Total")}: PKR ${money(receipt.total)}`);
  lines.push(`${tr("paidAmount", "Paid")}: PKR ${money(receipt.paid)}`);
  if (Number(receipt.borrowDeduction) > 0) lines.push(`${tr("paidFromBorrowed", "Paid from store credit")}: PKR ${money(receipt.borrowDeduction)}`);
  if (Number(receipt.change) > 0) lines.push(`${tr("changeReturned", "Change")}: PKR ${money(receipt.change)}`);
  lines.push(`${tr("remainingLoan", "Remaining")}: PKR ${money(receipt.remaining)}`);
  lines.push(printerSettings.footer || tr("thankYou", "Thank you for shopping!"));
  return lines.filter(Boolean).join("\n");
}
