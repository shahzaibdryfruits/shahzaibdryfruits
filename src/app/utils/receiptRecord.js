import { reportPeriod } from "./finance.js";

function readTimestamp(value) {
  if (!value) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "object" && typeof value.toDate === "function") return value.toDate().toISOString();
  return undefined;
}
function nonNegativeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}
function todayKey() { return reportPeriod("today").start; }

// Split a legacy receipt (single `paid` + a `paymentMethod` string) into the
// cash/online buckets the ledger needs. Bills written before the split existed
// carry no breakdown, so their whole paid amount is attributed to the method
// they recorded — defaulting to cash, which is what the POS always used.
function tendersFromDoc(data) {
  const paid = nonNegativeNumber(data.paid);
  if (data.cashPaid != null || data.onlinePaid != null) {
    return { cashPaid: nonNegativeNumber(data.cashPaid), onlinePaid: nonNegativeNumber(data.onlinePaid) };
  }
  const method = String(data.paymentMethod || "cash").toLowerCase();
  const isOnline = method.includes("online") || method.includes("bank") || method.includes("card") || method.includes("easypaisa") || method.includes("jazz");
  return isOnline ? { cashPaid: 0, onlinePaid: paid } : { cashPaid: paid, onlinePaid: 0 };
}

export function receiptFromDoc(id, data) {
  const generatedAt = readTimestamp(data.generatedAt) || readTimestamp(data.receiptGeneratedAt) || readTimestamp(data.createdAt);
  return {
    id: String(data.id || id),
    billNumber: data.billNumber ?? null,
    date: String(data.date || todayKey()),
    customerName: String(data.customerName || "Walk-in Customer"),
    customerId: String(data.customerId || "WALK-IN"),
    customerPhone: typeof data.customerPhone === "string" ? data.customerPhone : void 0,
    customerPhone2: String(data.customerPhone2 || ""),
    customerLocation: typeof data.customerLocation === "string" ? data.customerLocation : "",
    subtotal: nonNegativeNumber(data.subtotal ?? data.total),
    discount: nonNegativeNumber(data.discount),
    tax: nonNegativeNumber(data.tax),
    expense: nonNegativeNumber(data.expense),
    expenseLabel: typeof data.expenseLabel === "string" ? data.expenseLabel : "Expenses",
    // Always an array, so the receipt print and the bill editor have one shape
    // to read. Bills written before itemized expenses existed carry only the
    // single `expense`/`expenseLabel` pair, which becomes one row here.
    expenses: Array.isArray(data.expenses) && data.expenses.length
      ? data.expenses.map((entry) => ({
          label: typeof entry?.label === "string" && entry.label ? entry.label : "Expenses",
          amount: nonNegativeNumber(entry?.amount)
        }))
      : nonNegativeNumber(data.expense) > 0
        ? [{ label: typeof data.expenseLabel === "string" && data.expenseLabel ? data.expenseLabel : "Expenses", amount: nonNegativeNumber(data.expense) }]
        : [],
    previousBalance: nonNegativeNumber(data.previousBalance),
    total: nonNegativeNumber(data.total),
    // Bills predating this field get it derived, so sales figures are correct
    // across the whole history without a migration.
    netSubtotal: data.netSubtotal != null
      ? nonNegativeNumber(data.netSubtotal)
      : Math.max(0, nonNegativeNumber(data.total) - nonNegativeNumber(data.previousBalance)),
    paid: nonNegativeNumber(data.paid),
    ...tendersFromDoc(data),
    remaining: nonNegativeNumber(data.remaining),
    change: nonNegativeNumber(data.change),
    paymentMethod: typeof data.paymentMethod === "string" ? data.paymentMethod : "cash",
    finance: data.finance || null,
    whatsappConsentPhone: String(data.whatsappConsentPhone || ""),
    whatsappRequest: data.whatsappRequest || null,
    items: Array.isArray(data.items) ? data.items : [],
    remainingItems: Array.isArray(data.remainingItems) ? data.remainingItems : [],
    transfers: Array.isArray(data.transfers) ? data.transfers : [],
    returnedItems: data.returnedItems && typeof data.returnedItems === "object" ? data.returnedItems : {},
    returnTotal: nonNegativeNumber(data.returnTotal),
    status: typeof data.status === "string" ? data.status : "active",
    borrowDeduction: nonNegativeNumber(data.borrowDeduction),
    borrowedBalanceAfter: nonNegativeNumber(data.borrowedBalanceAfter),
    previousBill: data.previousBill && typeof data.previousBill === "object" ? data.previousBill : null,
    generatedAt,
    receiptGenerated: Boolean(data.receiptGenerated),
    createdAt: readTimestamp(data.createdAt),
    createdBy: typeof data.createdBy === "string" ? data.createdBy : void 0,
    // Tamper-evident trail of every correction made to this bill after it was
    // issued. Kept on the record, deliberately not printed on the receipt.
    edits: Array.isArray(data.edits) ? data.edits : [],
    editedAt: readTimestamp(data.editedAt) ?? null,
    editedBy: data.editedBy || null,
    // Must coalesce to null: readTimestamp() yields undefined when the field
    // is absent, and Firestore rejects undefined in a set()/merge write.
    deletedAt: readTimestamp(data.deletedAt) ?? null,
    deletedBy: data.deletedBy || null
  };
}
