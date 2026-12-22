/**
 * borrowedLoanService.js
 * Firestore service for the "borrowedLoans" collection.
 *
 * Collection path: borrowedLoans/{loanId}
 * Sub-collection:  borrowedLoans/{loanId}/repayments/{repaymentId}
 */

import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  updateDoc,
  serverTimestamp,
  query,
  orderBy,
  Timestamp,
} from "firebase/firestore";
import { db } from "../firebase"; // adjust path to your firebase init file

const COL = "borrowedLoans";

/* ─── Helpers ───────────────────────────────────────────────────── */

/** Derive status from amounts and due date. */
function deriveStatus(remainingAmount, dueDate) {
  if (Number(remainingAmount) <= 0) return "paid";
  if (dueDate) {
    const due =
      dueDate instanceof Timestamp ? dueDate.toDate() : new Date(dueDate);
    if (due < new Date()) return "overdue";
  }
  return "active";
}

/** Convert Firestore doc snapshot → plain JS object. */
function docToLoan(snapshot) {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    ...data,
    dateTaken:
      data.dateTaken instanceof Timestamp
        ? data.dateTaken.toDate().toISOString().split("T")[0]
        : data.dateTaken || "",
    dueDate:
      data.dueDate instanceof Timestamp
        ? data.dueDate.toDate().toISOString().split("T")[0]
        : data.dueDate || "",
    createdAt:
      data.createdAt instanceof Timestamp
        ? data.createdAt.toDate().toISOString()
        : data.createdAt || "",
    // Normalised to an ISO string (or null) so callers can sort, compare and
    // date-format it without knowing it came back as a Firestore Timestamp.
    deletedAt:
      data.deletedAt instanceof Timestamp
        ? data.deletedAt.toDate().toISOString()
        : data.deletedAt || null,
    deletedBy: data.deletedBy || null,
  };
}

function repaymentDocToObj(snapshot) {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    ...data,
    date:
      data.date instanceof Timestamp
        ? data.date.toDate().toISOString().split("T")[0]
        : data.date || "",
  };
}

/* ─── Borrowed Loan CRUD ────────────────────────────────────────── */

/**
 * Fetch all borrowed loans ordered by createdAt desc.
 * @returns {Promise<Array>}
 */
// ── Read cache ────────────────────────────────────────────────────────────
// getDocs() always costs a read per document, and the POS calls
// fetchBorrowedLoans() on every mount just to populate the lender picker — a
// cashier switching screens re-read the whole collection each time. A short
// TTL is enough to collapse that, and every write below drops the cache so a
// newly recorded loan or repayment is never served stale.
const LOANS_CACHE_TTL_MS = 60 * 1000;
let loansCache = null;

export function invalidateBorrowedLoansCache() {
  loansCache = null;
}

export async function fetchBorrowedLoans({ force = false } = {}) {
  if (!force && loansCache && Date.now() - loansCache.at < LOANS_CACHE_TTL_MS) {
    return loansCache.loans;
  }
  const q = query(collection(db, COL), orderBy("createdAt", "desc"));
  const snap = await getDocs(q);
  // Filtered here rather than with a where() clause: `deletedAt == null`
  // combined with the orderBy would need a composite index, and the collection
  // is small enough that one query returning everything is cheaper anyway.
  const loans = snap.docs.map(docToLoan).filter((loan) => !loan.deletedAt);
  loansCache = { at: Date.now(), loans };
  return loans;
}

/**
 * Soft-deleted loans, newest deletion first — for the Recycle Bin.
 * @returns {Promise<Array>}
 */
export async function fetchDeletedBorrowedLoans() {
  const q = query(collection(db, COL), orderBy("createdAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs
    .map(docToLoan)
    .filter((loan) => loan.deletedAt)
    .sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
}

/**
 * Fetch a single borrowed loan by id (includes repayments sub-collection).
 * @param {string} loanId
 * @returns {Promise<Object>}
 */
export async function fetchBorrowedLoan(loanId) {
  const snap = await getDoc(doc(db, COL, loanId));
  if (!snap.exists()) throw new Error("Loan not found.");
  const loan = docToLoan(snap);
  loan.repayments = await fetchRepayments(loanId);
  return loan;
}

/**
 * Add a new borrowed loan.
 * @param {Object} formData - fields from the Add Loan form
 * @returns {Promise<string>} new document id
 */
export async function addBorrowedLoan(formData) {
  // Dropped up front, not after the write: if the write throws we still want
  // the next read to go to the server rather than serve a stale list.
  invalidateBorrowedLoansCache();
  const amount = Number(formData.amount || 0);
  const remainingAmount = amount; // nothing paid yet

  const payload = {
    lenderName: (formData.lenderName || "").trim(),
    phone: (formData.phone || "").trim(),
    phone2: (formData.phone2 || "").trim(),
    cnic: (formData.cnic || "").trim(),
    amount,
    paidAmount: 0,
    remainingAmount,
    dateTaken: formData.dateTaken || new Date().toISOString().split("T")[0],
    dueDate: formData.dueDate || "",
    interestRate: Number(formData.interestRate || 0),
    notes: (formData.notes || "").trim(),
    status: deriveStatus(remainingAmount, formData.dueDate),
    createdAt: serverTimestamp(),
  };

  const ref = await addDoc(collection(db, COL), payload);
  return ref.id;
}

/**
 * Update fields of an existing borrowed loan.
 * @param {string} loanId
 * @param {Object} updates
 */
export async function updateBorrowedLoan(loanId, updates) {
  invalidateBorrowedLoansCache();
  const ref = doc(db, COL, loanId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("Loan not found.");

  const existing = snap.data();
  const newRemaining =
    updates.remainingAmount !== undefined
      ? Number(updates.remainingAmount)
      : Number(existing.remainingAmount);
  const newDueDate =
    updates.dueDate !== undefined ? updates.dueDate : existing.dueDate;

  const payload = {
    ...updates,
    remainingAmount: newRemaining,
    status: deriveStatus(newRemaining, newDueDate),
  };

  await updateDoc(ref, payload);
}

/**
 * Soft-delete a borrowed loan.
 *
 * Only the parent document is stamped — the repayments and borrowings
 * sub-collections are deliberately left untouched. That is what makes this
 * recoverable: restoring is just clearing the stamp, and the full payment
 * history is still sitting exactly where it was.
 *
 * (The old implementation deleted the sub-collections first and then the
 * parent, which destroyed the payment history irreversibly.)
 *
 * The Apps Script archive reads both sub-collections into the sheet row before
 * the 60-day purge removes anything, so even a purged loan can be rebuilt.
 *
 * @param {string} loanId
 * @param {string} [deletedBy] - who deleted it, for the audit trail
 */
export async function deleteBorrowedLoan(loanId, deletedBy = "System") {
  invalidateBorrowedLoansCache();
  await updateDoc(doc(db, COL, loanId), {
    deletedAt: serverTimestamp(),
    deletedBy,
  });
}

/**
 * Restore a soft-deleted borrowed loan, sub-collections and all.
 * @param {string} loanId
 */
export async function restoreBorrowedLoan(loanId) {
  invalidateBorrowedLoansCache();
  await updateDoc(doc(db, COL, loanId), {
    deletedAt: null,
    deletedBy: null,
  });
}

/* ─── Repayments ────────────────────────────────────────────────── */

/**
 * Fetch repayments for a loan ordered by date desc.
 * @param {string} loanId
 * @returns {Promise<Array>}
 */
export async function fetchRepayments(loanId) {
  const q = query(
    collection(db, COL, loanId, "repayments"),
    orderBy("date", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map(repaymentDocToObj);
}

/**
 * Record a repayment against a borrowed loan.
 * Automatically updates paidAmount, remainingAmount, and status on the parent doc.
 * @param {string} loanId
 * @param {{ amount: number, date: string, note: string }} repaymentData
 */
export async function addRepayment(loanId, repaymentData) {
  invalidateBorrowedLoansCache();
  const repAmount = Number(repaymentData.amount || 0);
  if (repAmount <= 0) throw new Error("Repayment amount must be greater than 0.");

  const loanRef = doc(db, COL, loanId);
  const loanSnap = await getDoc(loanRef);
  if (!loanSnap.exists()) throw new Error("Loan not found.");

  const loan = loanSnap.data();
  const newPaid = Number(loan.paidAmount || 0) + repAmount;
  const newRemaining = Math.max(0, Number(loan.remainingAmount || 0) - repAmount);
  const newStatus = deriveStatus(newRemaining, loan.dueDate);

  // Write repayment doc
  await addDoc(collection(db, COL, loanId, "repayments"), {
    amount: repAmount,
    date: repaymentData.date || new Date().toISOString().split("T")[0],
    note: (repaymentData.note || "").trim(),
    createdAt: serverTimestamp(),
  });

  // Update parent loan doc
  await updateDoc(loanRef, {
    paidAmount: newPaid,
    remainingAmount: newRemaining,
    status: newStatus,
  });
}

/* ─── Additional Borrowings ─────────────────────────────────────── */

/**
 * Borrow more money against an existing lender record (e.g. after the original
 * was repaid). Increases amount + remainingAmount, reactivates status, and logs
 * the event in a `borrowings` sub-collection.
 * @param {string} loanId
 * @param {{ amount: number, date: string, note: string }} borrowData
 */
export async function addBorrowing(loanId, borrowData) {
  invalidateBorrowedLoansCache();
  const addAmount = Number(borrowData.amount || 0);
  if (addAmount <= 0) throw new Error("Borrow amount must be greater than 0.");

  const loanRef = doc(db, COL, loanId);
  const loanSnap = await getDoc(loanRef);
  if (!loanSnap.exists()) throw new Error("Loan not found.");

  const loan = loanSnap.data();
  const newAmount = Number(loan.amount || 0) + addAmount;
  const newRemaining = Number(loan.remainingAmount || 0) + addAmount;
  const newStatus = deriveStatus(newRemaining, loan.dueDate);

  await addDoc(collection(db, COL, loanId, "borrowings"), {
    amount: addAmount,
    date: borrowData.date || new Date().toISOString().split("T")[0],
    note: (borrowData.note || "").trim(),
    createdAt: serverTimestamp(),
  });

  await updateDoc(loanRef, {
    amount: newAmount,
    remainingAmount: newRemaining,
    status: newStatus,
  });
}

/**
 * Fetch additional-borrowing events for a loan, newest first.
 * @param {string} loanId
 * @returns {Promise<Array>}
 */
export async function fetchBorrowings(loanId) {
  const q = query(
    collection(db, COL, loanId, "borrowings"),
    orderBy("date", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map(repaymentDocToObj);
}

/* ─── Amount Corrections (audited) ──────────────────────────────── */

/**
 * Correct the principal amount of a borrowed loan (e.g. it was keyed as 2000
 * but should have been 1500). Adjusts remainingAmount by the difference and
 * appends a tamper-evident entry to the loan's `editLog` so the original value,
 * who changed it and when are preserved for anti-fraud review. This audit log is
 * never printed on the statement.
 * @param {string} loanId
 * @param {{ amount: number, reason?: string, by?: string }} data
 */
export async function editBorrowedLoanAmount(loanId, data) {
  invalidateBorrowedLoansCache();
  const newAmount = Number(data.amount || 0);
  if (newAmount <= 0) throw new Error("Loan amount must be greater than 0.");

  const loanRef = doc(db, COL, loanId);
  const snap = await getDoc(loanRef);
  if (!snap.exists()) throw new Error("Loan not found.");

  const loan = snap.data();
  const oldAmount = Number(loan.amount || 0);
  const delta = newAmount - oldAmount;
  if (delta === 0) return;

  const newRemaining = Math.max(0, Number(loan.remainingAmount || 0) + delta);
  const auditEntry = {
    at: new Date().toISOString(),
    by: (data.by || "System").trim(),
    target: "principal",
    from: oldAmount,
    to: newAmount,
    reason: (data.reason || "").trim(),
  };

  await updateDoc(loanRef, {
    amount: newAmount,
    remainingAmount: newRemaining,
    status: deriveStatus(newRemaining, loan.dueDate),
    editLog: [...(Array.isArray(loan.editLog) ? loan.editLog : []), auditEntry],
  });
}

/**
 * Correct the amount of a past "borrow more" event. Adjusts the parent loan's
 * amount + remainingAmount by the difference and records the change in both the
 * borrowing doc's `edits` array and the loan's `editLog`.
 * @param {string} loanId
 * @param {string} borrowingId
 * @param {{ amount: number, reason?: string, by?: string }} data
 */
export async function editBorrowing(loanId, borrowingId, data) {
  invalidateBorrowedLoansCache();
  const newAmount = Number(data.amount || 0);
  if (newAmount <= 0) throw new Error("Borrow amount must be greater than 0.");

  const loanRef = doc(db, COL, loanId);
  const borrowingRef = doc(db, COL, loanId, "borrowings", borrowingId);
  const [loanSnap, borrowingSnap] = await Promise.all([getDoc(loanRef), getDoc(borrowingRef)]);
  if (!loanSnap.exists()) throw new Error("Loan not found.");
  if (!borrowingSnap.exists()) throw new Error("Borrowing entry not found.");

  const loan = loanSnap.data();
  const borrowing = borrowingSnap.data();
  const oldAmount = Number(borrowing.amount || 0);
  const delta = newAmount - oldAmount;
  if (delta === 0) return;

  const newLoanAmount = Math.max(0, Number(loan.amount || 0) + delta);
  const newRemaining = Math.max(0, Number(loan.remainingAmount || 0) + delta);
  const at = new Date().toISOString();
  const by = (data.by || "System").trim();
  const reason = (data.reason || "").trim();

  await updateDoc(borrowingRef, {
    amount: newAmount,
    edits: [...(Array.isArray(borrowing.edits) ? borrowing.edits : []), { at, by, from: oldAmount, to: newAmount, reason }],
  });
  await updateDoc(loanRef, {
    amount: newLoanAmount,
    remainingAmount: newRemaining,
    status: deriveStatus(newRemaining, loan.dueDate),
    editLog: [...(Array.isArray(loan.editLog) ? loan.editLog : []), { at, by, target: `borrowing:${borrowingId}`, from: oldAmount, to: newAmount, reason }],
  });
}

/* ─── Dashboard Aggregates ──────────────────────────────────────── */

/**
 * Compute summary stats for the admin dashboard.
 * @param {Array} loans - result of fetchBorrowedLoans()
 * @returns {{ totalLoaned, totalPaid, totalRemaining, overdueCount }}
 */
export function computeBorrowedLoanStats(loans) {
  return loans.reduce(
    (acc, l) => ({
      totalLoaned: acc.totalLoaned + Number(l.amount || 0),
      totalPaid: acc.totalPaid + Number(l.paidAmount || 0),
      totalRemaining: acc.totalRemaining + Number(l.remainingAmount || 0),
      overdueCount: acc.overdueCount + (l.status === "overdue" ? 1 : 0),
    }),
    { totalLoaned: 0, totalPaid: 0, totalRemaining: 0, overdueCount: 0 }
  );
}
