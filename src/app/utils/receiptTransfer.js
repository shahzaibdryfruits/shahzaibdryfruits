const amount = value => Math.max(0, Number(value) || 0);
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// Pure plan used inside a Firestore transaction. A sale's debt movement is
// remaining - previousBalance; moving remaining itself would move old debt too.
export function planReceiptTransfer(receipt, source, target, input, actor, at = new Date().toISOString()) {
  const reason = String(input.reason || "").trim();
  if (!reason) throw new Error("Enter a reason for the transfer.");
  if (!target || target.deletedAt) throw new Error("Choose an existing customer or loan customer.");
  if (receipt.deletedAt) throw new Error("A deleted bill cannot be transferred.");
  if (target.id === receipt.customerId) throw new Error("This bill already belongs to that customer.");
  if (input.fromCustomerId !== receipt.customerId) throw new Error("This bill has changed customers. Reopen it and try again.");
  if (amount(receipt.returnTotal) > 0 || Object.values(receipt.returnedItems || {}).some(qty => amount(qty) > 0)) {
    throw new Error("Bills with returns cannot be transferred. Correct the return records first.");
  }
  if (source?.deletedAt) throw new Error("Restore the original customer before transferring this bill.");
  if (source && !(source.bills || []).some(bill => bill.id === receipt.id)) throw new Error("The original customer's bill history is missing this bill.");
  if ((target.bills || []).some(bill => bill.id === receipt.id)) throw new Error("The destination already has this bill in its history.");

  const credit = amount(receipt.borrowDeduction);
  if (credit && !source) throw new Error("This bill uses lender credit. Correct that deduction before transferring it.");
  if (credit > amount(target.borrowedBalance)) throw new Error("The destination customer has insufficient store credit for this bill's deduction.");
  const movement = money(amount(receipt.remaining) - amount(receipt.previousBalance));
  const sourceLoan = source ? money(amount(source.remainingLoan) - movement) : 0;
  if (sourceLoan < -0.01) throw new Error("Payments made after this bill prevent the transfer. Correct those payments first.");

  const previousBalance = amount(target.remainingLoan);
  const netSubtotal = receipt.netSubtotal == null
    ? money(amount(receipt.total) - amount(receipt.previousBalance)) : amount(receipt.netSubtotal);
  const total = money(previousBalance + netSubtotal);
  // Change was already handed back at checkout. Preserve that real movement.
  const remaining = money(total - amount(receipt.paid) - credit + amount(receipt.change));
  if (remaining < -0.01) throw new Error("The payment exceeds the destination customer's bill and balance. Correct the payment before transferring.");
  const audit = {
    at, by: actor, reason,
    fromCustomerId: receipt.customerId || "", fromCustomerName: receipt.customerName || "Walk-in",
    toCustomerId: target.id, toCustomerName: target.name,
    loanMoved: movement
  };
  const previousSale = (target.bills || []).find(bill => !bill.type);
  const receiptPatch = {
    customerId: target.id, customerName: target.name,
    customerPhone: target.phone || "", customerPhone2: target.phone2 || "", customerLocation: target.location || "",
    previousBalance, total, remaining: Math.max(0, remaining),
    previousBill: previousSale ? { id: previousSale.id, billNumber: previousSale.billNumber ?? null, date: previousSale.date || "", total: amount(previousSale.total) } : null,
    borrowedBalanceBefore: amount(target.borrowedBalance), borrowedBalanceAfter: money(amount(target.borrowedBalance) - credit),
    // Prior contact consent never transfers to a different person. Workers
    // supersede pending requests when the request on the bill is cleared.
    whatsappConsentPhone: "", whatsappRequest: null,
    transfers: [...(receipt.transfers || []), audit], transferredAt: at, transferredBy: actor
  };
  const originalBill = (source?.bills || []).find(bill => bill.id === receipt.id);
  const bill = {
    ...(originalBill || {}),
    id: receipt.id, billNumber: receipt.billNumber ?? null, date: receipt.date,
    total, paid: amount(receipt.paid), remaining: receiptPatch.remaining, change: amount(receipt.change),
    previousBalance, subtotal: amount(receipt.subtotal), discount: amount(receipt.discount), tax: amount(receipt.tax),
    expense: amount(receipt.expense), expenseLabel: receipt.expenseLabel || "Expenses", expenses: receipt.expenses || [],
    borrowDeduction: credit, items: receipt.items || [], remainingItems: receipt.remainingItems || []
  };
  const sourcePatch = source ? {
    remainingLoan: Math.max(0, sourceLoan),
    totalBills: Math.max(0, amount(source.totalBills) - 1),
    totalPaid: Math.max(0, money(amount(source.totalPaid) - amount(receipt.paid))),
    bills: source.bills.filter(entry => entry.id !== receipt.id),
    ...(credit ? {
      borrowedBalance: money(amount(source.borrowedBalance) + credit),
      borrowHistory: [{ id: `transfer-out-${receipt.id}-${at}`, date: at.slice(0, 10), type: "Bill Transfer", amount: credit, billNumber: receipt.billNumber ?? null, balanceAfter: money(amount(source.borrowedBalance) + credit), notes: reason }, ...(source.borrowHistory || [])]
    } : {})
  } : null;
  const targetPatch = {
    remainingLoan: receiptPatch.remaining,
    totalBills: amount(target.totalBills) + 1,
    totalPaid: money(amount(target.totalPaid) + amount(receipt.paid)),
    bills: [bill, ...(target.bills || [])],
    ...(credit ? {
      borrowedBalance: receiptPatch.borrowedBalanceAfter,
      borrowHistory: [{ id: `transfer-in-${receipt.id}-${at}`, date: at.slice(0, 10), type: "Bill Deduction", amount: -credit, billNumber: receipt.billNumber ?? null, balanceAfter: receiptPatch.borrowedBalanceAfter, notes: reason }, ...(target.borrowHistory || [])]
    } : {})
  };
  return { receiptPatch, sourcePatch, targetPatch };
}
