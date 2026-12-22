/**
 * Correcting or deleting entries in a customer's loan history.
 *
 * Loans and repayments live inside the customer document's `bills[]`. A loan
 * entry ("Loan Added" / "Manual Loan") only moved the customer's balance. A
 * repayment (`type: "Payment"`) moved three things: the balance, the
 * till/bank, and that day's report totals. So a correction is never "change a
 * number" — it's "undo exactly what the entry did, then apply the corrected
 * version", and a delete is a soft delete that keeps who/when/why.
 *
 * Kept free of Firebase and React (like purchases.js) so the same functions
 * run inside AppContext's transaction, drive the Loans screen's preview, and
 * can be tested on their own.
 */

function nonNeg(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function todayKey() {
  return new Date().toLocaleDateString("en-CA");
}

/**
 * Whether a repayment landed in the bank rather than the till. Same test
 * recordLoanPayment has always used, shared so a correction reverses the
 * payment out of the account it actually went into.
 */
export function isOnlineTender(method) {
  return /online|bank|card|easypaisa|jazz/i.test(method || "");
}

/**
 * How much a Payment entry actually took off the balance. recordLoanPayment
 * clamps the balance at zero, so an over-payment cleared less debt than the
 * cash handed over — putting back `paid` blindly would re-add debt that never
 * existed.
 */
export function paymentLoanEffect(entry) {
  const paid = nonNeg(entry?.paid);
  if (entry?.previousLoan == null || entry?.newLoan == null) return paid;
  return Math.min(paid, Math.max(0, nonNeg(entry.previousLoan) - nonNeg(entry.newLoan)));
}

/**
 * Signed till/bank movement that turns payment `from` into payment `to`.
 * Deleting is just `to.amount = 0`. Netted per account so each ledger and
 * period document gets a single write.
 */
export function repaymentMoneyDelta(from, to) {
  const split = ({ amount, method }) => {
    const value = nonNeg(amount);
    return isOnlineTender(method) ? { cash: 0, bank: value } : { cash: value, bank: 0 };
  };
  const before = split(from);
  const after = split(to);
  return { cash: after.cash - before.cash, bank: after.bank - before.bank };
}

/**
 * Why `amount` can't replace this payment, or "" when it can. A payment can't
 * have covered more than was owed when it was taken, and correcting it can't
 * push today's balance below zero.
 */
export function paymentAmountProblem(entry, balance, amount) {
  const value = Number(amount);
  if (amount === "" || amount == null || !Number.isFinite(value) || value <= 0) {
    return "Payment amount must be greater than zero. To remove a payment, delete it instead.";
  }
  if (entry.previousLoan != null && value > nonNeg(entry.previousLoan)) {
    return `The customer owed PKR ${nonNeg(entry.previousLoan).toLocaleString()} when this payment was taken, so it can't be more than that.`;
  }
  const most = nonNeg(balance) + paymentLoanEffect(entry);
  if (value > most) {
    return `That would take the balance below zero. The most this payment can be is PKR ${most.toLocaleString()}.`;
  }
  return "";
}

function liveEntry(customer, entryId, types, label) {
  const bills = Array.isArray(customer?.bills) ? customer.bills : [];
  const entry = bills.find((bill) => bill.id === entryId);
  if (!entry || !types.includes(entry.type)) throw new Error(`${label} entry was not found.`);
  if (entry.deletedAt) throw new Error(`This ${label.toLowerCase()} has already been deleted.`);
  return { bills, entry };
}

function livePayment(customer, entryId) {
  return liveEntry(customer, entryId, ["Payment"], "Payment");
}

/** History entry types that record money lent to the customer by hand. */
export const LOAN_ENTRY_TYPES = ["Loan Added", "Manual Loan"];

/** What a loan entry added to the balance (same read as editLoanEntry). */
export function loanEntryAmount(entry) {
  return nonNeg(entry?.amountAdded ?? entry?.total);
}

/**
 * Why this loan entry can't be deleted, or "" when it can. Balances never go
 * below zero in this app, so a loan the customer has already partly paid back
 * can't simply vanish — the payments against it have to be sorted out first.
 */
export function loanEntryDeleteProblem(entry, balance) {
  const amount = loanEntryAmount(entry);
  if (amount > nonNeg(balance)) {
    return `Deleting this loan of PKR ${amount.toLocaleString()} would take the balance (PKR ${nonNeg(balance).toLocaleString()}) below zero — some of it has already been paid back. Correct or delete those payments first.`;
  }
  return "";
}

/**
 * The customer after deleting one loan entry keyed by mistake (entered twice,
 * wrong customer). Soft delete: the entry stays in bills[] stamped with who
 * removed it, when and why, and the amount comes off the balance. Giving a
 * loan never touched the till/bank, so neither does deleting one.
 *
 * @returns {{ updated: object, money: null }}
 */
export function planLoanEntryDelete(customer, entryId, input, actor) {
  const { bills, entry } = liveEntry(customer, entryId, LOAN_ENTRY_TYPES, "Loan");
  const reason = cleanText(input.reason);
  if (!reason) throw new Error("A reason is required to delete a loan.");

  const balance = nonNeg(customer.remainingLoan);
  const problem = loanEntryDeleteProblem(entry, balance);
  if (problem) throw new Error(problem);

  const deletedEntry = {
    ...entry,
    deletedAt: new Date().toISOString(),
    deletedBy: actor,
    deleteReason: reason
  };
  return {
    updated: {
      ...customer,
      remainingLoan: balance - loanEntryAmount(entry),
      bills: bills.map((bill) => (bill.id === entryId ? deletedEntry : bill))
    },
    money: null
  };
}

/**
 * The customer after correcting one payment's amount and/or method, plus the
 * till/bank movement that correction implies. The original figures, who
 * changed them, when and why are appended to the entry's `edits[]`.
 *
 * @returns {{ updated: object, money: { date: string, cash: number, bank: number } }}
 */
export function planPaymentEdit(customer, entryId, input, actor) {
  const { bills, entry } = livePayment(customer, entryId);
  const reason = cleanText(input.reason);
  if (!reason) throw new Error("A reason is required to change a payment.");

  const balance = nonNeg(customer.remainingLoan);
  const problem = paymentAmountProblem(entry, balance, input.amount);
  if (problem) throw new Error(problem);

  const newAmount = nonNeg(input.amount);
  const oldAmount = nonNeg(entry.paid);
  const oldMethod = cleanText(entry.paymentMethod) || "cash";
  const newMethod = cleanText(input.method) || oldMethod;
  if (newAmount === oldAmount && newMethod === oldMethod) throw new Error("Nothing was changed.");

  const audit = {
    at: new Date().toISOString(),
    by: actor,
    from: oldAmount,
    to: newAmount,
    fromMethod: oldMethod,
    toMethod: newMethod,
    reason
  };
  const updatedEntry = {
    ...entry,
    paid: newAmount,
    paymentMethod: newMethod,
    // Keep the entry's own before/after snapshot true to the corrected amount,
    // so paymentLoanEffect() reads right if it's corrected again later.
    ...(entry.previousLoan != null ? { newLoan: nonNeg(entry.previousLoan) - newAmount } : {}),
    editedAt: audit.at,
    editedBy: audit.by,
    edits: [...(Array.isArray(entry.edits) ? entry.edits : []), audit]
  };

  return {
    updated: {
      ...customer,
      remainingLoan: balance + paymentLoanEffect(entry) - newAmount,
      totalPaid: Math.max(0, nonNeg(customer.totalPaid) - oldAmount + newAmount),
      bills: bills.map((bill) => (bill.id === entryId ? updatedEntry : bill))
    },
    money: {
      date: entry.date || todayKey(),
      ...repaymentMoneyDelta({ amount: oldAmount, method: oldMethod }, { amount: newAmount, method: newMethod })
    }
  };
}

/**
 * The customer after deleting one payment. Like every delete in this app it's
 * a soft delete: the entry stays in bills[] stamped with who removed it, when
 * and why, and only stops counting — the debt it cleared goes back on the
 * account and the money comes back out of the till/bank.
 *
 * @returns {{ updated: object, money: { date: string, cash: number, bank: number } }}
 */
export function planPaymentDelete(customer, entryId, input, actor) {
  const { bills, entry } = livePayment(customer, entryId);
  const reason = cleanText(input.reason);
  if (!reason) throw new Error("A reason is required to delete a payment.");

  const amount = nonNeg(entry.paid);
  const method = cleanText(entry.paymentMethod) || "cash";
  const deletedEntry = {
    ...entry,
    deletedAt: new Date().toISOString(),
    deletedBy: actor,
    deleteReason: reason
  };

  return {
    updated: {
      ...customer,
      remainingLoan: nonNeg(customer.remainingLoan) + paymentLoanEffect(entry),
      totalPaid: Math.max(0, nonNeg(customer.totalPaid) - amount),
      bills: bills.map((bill) => (bill.id === entryId ? deletedEntry : bill))
    },
    money: {
      date: entry.date || todayKey(),
      ...repaymentMoneyDelta({ amount, method }, { amount: 0, method })
    }
  };
}
