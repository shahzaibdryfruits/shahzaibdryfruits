import { useSearchParams } from "react-router";
import { LoanAgeBadge, LoanReminderSummary } from "../common/LoanReminders.jsx";
import { useLoanReminders } from "../../hooks/useLoanReminders.js";
import { getLoanStatus } from "../../utils/loanReminders.js";
/**
 * Loans.jsx (updated)
 * Customer Loans — money owed TO the store.
 * Added: ArrowUpRight badge + green accent header to contrast with BorrowedLoans (rose).
 * All business logic is identical to the original.
 */

import { useEffect, useMemo, useState } from "react";
import { useApp } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { printThermal } from "../../services/receiptService.js";
import { ShareSheet, PrintArea } from "../common/ShareSheet.jsx";
import { LoanStatementBody } from "../common/LoanStatement.jsx";
import { LoanHistoryFilters } from "../common/LoanHistoryFilters.jsx";
import { filterLoanHistory, statementRange } from "../../utils/loanStatementRange.js";
import { prepareLoanStatementShare } from "../../utils/loanStatementText.js";
import { CustomerBillReceipt } from "../common/CustomerBillReceipt.jsx";
import { isSaleHistoryEntry } from "../../utils/receiptLookup.js";
import { makeTr } from "../../utils/tr.js";
import { isOnlineTender, loanEntryAmount, loanEntryDeleteProblem, paymentAmountProblem, paymentLoanEffect, repaymentMoneyDelta } from "../../utils/loanCorrections.js";
import {
 AlertTriangle, ArrowUpRight, ArrowDownLeft, CreditCard, Eye, CheckCircle,
 Pencil, Plus, Trash2, Users, X, Search, Wallet, ChevronDown, PlusCircle, Printer, Share2,
} from "lucide-react";

const emptyCustomerForm = { id: "", name: "", phone: "", phone2: "", location: "" };
const emptyLoanForm = {
 id: "", name: "", phone: "", phone2: "", location: "",
 amount: "", remainingLoan: "", loanDueDate: "",
};

function displayText(value) {
 return value == null || String(value).trim() === "" ? "—" : String(value);
}
function money(value) { return Number(value || 0).toLocaleString(); }
function latestLoanAmount(customer) {
 const bills = Array.isArray(customer.bills) ? customer.bills : [];
 const loanBill = bills.find((bill) => Number(bill?.remaining || 0) > 0);
 return Number(loanBill?.total || customer.remainingLoan || 0);
}

// History entries only a credit relationship produces. A zero-balance customer
// with any of these (or a bill left part-unpaid) has borrowed before, which is
// what puts them on the Paid off tab — cash-only customers stay off it. Deleted
// entries were mistakes, so they don't count.
const CREDIT_ENTRY_TYPES = new Set(["Payment", "Loan Added", "Manual Loan"]);
function hadLoan(customer) {
 const bills = Array.isArray(customer.bills) ? customer.bills : [];
 return bills.some((bill) => !bill?.deletedAt && (CREDIT_ENTRY_TYPES.has(bill?.type) || Number(bill?.remaining || 0) > 0));
}
function isPaidOff(customer) {
 return Number(customer.remainingLoan || 0) <= 0 && hadLoan(customer);
}
// bills[] is newest-first, so the head is the last thing that happened.
function lastActivityDate(customer) {
 return customer.bills?.[0]?.date || "";
}

// Existing customers a "New customer" loan probably means. Phone is compared on
// its last 10 digits so 0300…, +92300… and 92300… all match; an exact name is
// flagged too, since retyping a returning customer's name is how duplicate
// accounts (and split histories) get made.
function likelyExistingCustomers(customers, form) {
 const digits = (value) => String(value || "").replace(/\D/g, "").slice(-10);
 const phones = [form.phone, form.phone2].map(digits).filter((phone) => phone.length >= 7);
 const name = String(form.name || "").trim().toLowerCase();
 if (!phones.length && !name) return [];
 return customers
 .filter((c) =>
 (phones.some((phone) => [c.phone, c.phone2].some((value) => digits(value) === phone))) ||
 (name && String(c.name || "").trim().toLowerCase() === name))
 .slice(0, 3);
}

const PAYMENT_METHODS = ["cash", "card", "bank"];
const DELETE_CONFIRM_WORD = "DELETE";

// Who changed an entry, when, from what to what and why. Rendered wherever an
// entry can be corrected, so every correction stays visible next to it.
function AuditTrail({ edits, t }) {
 if (!Array.isArray(edits) || edits.length === 0) return null;
 return (
 <div className="bg-amber-50/60 border border-amber-100 rounded-lg p-2.5">
 <p className="text-[10px] font-extrabold text-amber-700 uppercase tracking-wide mb-1.5 flex items-center gap-1"><AlertTriangle size={11} /> {t("editHistory") || "Edit history"}</p>
 <div className="space-y-1.5">
 {edits.map((ed, i) => (
 <div key={i} className="text-[11px] text-gray-600">
 <span className="font-semibold" dir="ltr">PKR {money(ed.from)} → PKR {money(ed.to)}</span>
 {ed.fromMethod && ed.toMethod && ed.fromMethod !== ed.toMethod && (
 <span className="font-semibold capitalize"> · {ed.fromMethod} → {ed.toMethod}</span>
 )}
 <span className="text-gray-400"> · {ed.by || "—"} · {ed.at ? new Date(ed.at).toLocaleString("en-PK") : ""}</span>
 {ed.reason && <p className="text-gray-500 italic">"{ed.reason}"</p>}
 </div>
 ))}
 </div>
 </div>
 );
}

function Loans() {
 const {
 t, customers, addCustomer, updateCustomer, addLoan,
 updateLoan, addLoanAmount, recordLoanPayment, recordCustomerBorrow, editLoanEntry, editLoanPayment, deleteLoanPayment, deleteLoanEntry, deleteCustomer, showSuccess, showError, storeInfo,
 printerSettings, language,
 } = useApp();
 // Same RTL/typography rules the sales receipt (ReceiptModal) prints with, so
 // a loan slip and a sales receipt look like they came from the same till.
 const isRTL = language === "ur";
 const startAlign = isRTL ? "text-right" : "text-left";
 const endAlign = isRTL ? "text-left" : "text-right";

 // The View modal tracks an ID, not a snapshot of the customer. Its statement
 // is now something the owner sends to the customer over WhatsApp, so it has to
 // reflect the live record — a copy captured on click goes stale the moment a
 // bill or payment lands from the till.
 const [searchParams, setSearchParams] = useSearchParams();
 const [selectedId, setSelectedId] = useState(searchParams.get("customer"));
 const [historyRange, setHistoryRange] = useState({ start: "", end: "" });
 const historyRangeInfo = statementRange(historyRange);
 useEffect(() => { setHistoryRange({ start: "", end: "" }); }, [selectedId]);
 const { reminders, today } = useLoanReminders(customers);
 const reminderFilter = searchParams.get("reminder") || "all";
 useEffect(() => {
   const id = searchParams.get("customer");
   if (id) setSelectedId(id);
 }, [searchParams]);
 const [deleteTarget, setDeleteTarget] = useState(null);
 const [showCustomerModal, setShowCustomerModal] = useState(false);
 const [showLoanModal, setShowLoanModal] = useState(false);
 const [editingCustomerId, setEditingCustomerId] = useState(null);
 const [editingLoanId, setEditingLoanId] = useState(null);
 const [customerForm, setCustomerForm] = useState(emptyCustomerForm);
 const [loanForm, setLoanForm] = useState(emptyLoanForm);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState(null);
 const [search, setSearch] = useState("");
 const [payTarget, setPayTarget] = useState(null);
 const [payForm, setPayForm] = useState({ amount: "", method: "cash", notes: "", date: "" });
 const [showBorrow, setShowBorrow] = useState(false);
 const [borrowForm, setBorrowForm] = useState({ customerId: "", amount: "", notes: "", date: "" });
 const [addMoreTarget, setAddMoreTarget] = useState(null);
 // Customer to offer a print slip for, right after a loan is actually handed
 // over — a short handoff receipt, not the full statement in the View modal.
 const [slipTarget, setSlipTarget] = useState(null);
 // Same idea, for the other direction of money: a receipt handed to the
 // customer right after their payment is recorded.
 const [paySlipTarget, setPaySlipTarget] = useState(null);
 const [addMoreForm, setAddMoreForm] = useState({ amount: "", notes: "", date: "" });
 const [expandedBillId, setExpandedBillId] = useState(null);
 const [billReceiptTarget, setBillReceiptTarget] = useState(null);
 const [editEntryTarget, setEditEntryTarget] = useState(null); // loan history entry being corrected
 const [editEntryForm, setEditEntryForm] = useState({ amount: "", reason: "" });
 // Recorded repayments can be corrected, and payments or loans deleted, but
 // each changes what the customer owes, so each goes through its own confirm
 // modal with a mandatory reason. One delete modal serves both entry kinds.
 const [payEditTarget, setPayEditTarget] = useState(null);
 const [payEditForm, setPayEditForm] = useState({ amount: "", method: "cash", reason: "" });
 const [deleteEntryTarget, setDeleteEntryTarget] = useState(null);
 const [deleteEntryForm, setDeleteEntryForm] = useState({ reason: "", confirm: "" });
 // "active" = still owes; "paidOff" = cleared everything but kept on file, so
 // a returning customer gets a new loan on the same account and history.
 const [tab, setTab] = useState("active");
 // Whatever slip the owner chose to send. One piece of state for all three
 // (statement / loan slip / payment slip) because the share sheet only needs to
 // know which off-screen node to rasterise and what caption to attach.
 const [shareTarget, setShareTarget] = useState(null);

 const tr = makeTr(t);

 // ── Share a slip ─────────────────────────────────────────────────────────
 // Each opener names the off-screen node to rasterise and the caption that
 // rides along with it. The customer's phone is passed through so the desktop
 // fallback can open the right wa.me chat.
 const openStatementShare = (customer) => {
 if (!customer || historyRangeInfo.error) return;
 const statement = prepareLoanStatementShare({ customer, storeInfo, printerSettings, dateRange: historyRange, isRTL, t });
 const period = historyRangeInfo.active ? `${tr("statementPeriod", "Period")}: ${historyRange.start || tr("beginning", "Beginning")} — ${historyRange.end || tr("latest", "Latest")}` : tr("allHistory", "All history");
 setShareTarget({
 elementId: "loan-share-print-area",
 title: `${tr("shareStatement", "Share statement")} — ${customer.name}`,
 subtitle: `${period} · ${tr("currentRemainingAmount", "Current remaining amount")} PKR ${money(customer.remainingLoan)}`,
 filenameBase: `loan-statement-${customer.id}${historyRangeInfo.active ? `-${historyRange.start || "beginning"}-${historyRange.end || "latest"}` : ""}`,
 shareTitle: `${storeInfo?.name} — ${tr("loanStatement", "Loan Statement")}`,
 message: statement.message,
 statementSnapshot: statement.snapshot,
 phone: customer.phone || "",
 phone2: customer.phone2 || ""
 });
 };

 const openLoanSlipShare = (customer) => {
 const totalLoan = Number(customer.totalPaid || 0) + Number(customer.remainingLoan || 0);
 setShareTarget({
 elementId: "loan-slip-print-area",
 title: `${tr("shareSlip", "Share slip")} — ${customer.name}`,
 subtitle: `${tr("remainingAmount", "Remaining")} PKR ${money(customer.remainingLoan)}`,
 filenameBase: `loan-slip-${customer.id}`,
 shareTitle: `${storeInfo?.name} — ${tr("loanSlip", "Loan Receipt")}`,
 message: [
 storeInfo?.name,
 `${tr("loanSlip", "Loan Receipt")} — ${customer.name}`,
 `${tr("date", "Date")}: ${new Date().toLocaleDateString("en-PK")}`,
 `${tr("loanAmount", "Loan Amount")}: PKR ${money(totalLoan)}`,
 `${tr("totalPaid", "Total Paid")}: PKR ${money(customer.totalPaid)}`,
 `${tr("remainingAmount", "Remaining")}: PKR ${money(customer.remainingLoan)}`
 ].join("\n"),
 phone: customer.phone || "",
 phone2: customer.phone2 || ""
 });
 };

 const openPaymentSlipShare = (customer) => {
 const entry = customer.bills?.[0] || {};
 setShareTarget({
 elementId: "payment-slip-print-area",
 title: `${tr("shareReceipt", "Share receipt")} — ${customer.name}`,
 subtitle: `${tr("paidAmount", "Paid")} PKR ${money(entry.paid)}`,
 filenameBase: `payment-receipt-${customer.id}`,
 shareTitle: `${storeInfo?.name} — ${tr("paymentReceipt", "Payment Receipt")}`,
 message: [
 storeInfo?.name,
 `${tr("paymentReceipt", "Payment Receipt")} — ${customer.name}`,
 `${tr("date", "Date")}: ${entry.date || new Date().toLocaleDateString("en-PK")}`,
 `${tr("paidAmount", "Paid")}: PKR ${money(entry.paid)}`,
 `${tr("remainingAmount", "Remaining")}: PKR ${money(entry.newLoan)}`
 ].join("\n"),
 phone: customer.phone || "",
 phone2: customer.phone2 || ""
 });
 };

 const term = search.trim().toLowerCase();
 const matchCustomer = (c) =>
 !term ||
 (c.name || "").toLowerCase().includes(term) ||
 (c.phone || "").toLowerCase().includes(term) ||
 (c.phone2 || "").toLowerCase().includes(term) ||
 (c.id || "").toLowerCase().includes(term);

 const loanCustomers = useMemo(
 () => customers.filter((c) => Number(c.remainingLoan || 0) > 0 && matchCustomer(c)),
 [customers, term]
 );
 const paidOffCustomers = useMemo(
 () => customers.filter((c) => isPaidOff(c) && matchCustomer(c)),
 [customers, term]
 );
 const filteredLoans = reminderFilter === "all" ? loanCustomers : loanCustomers.filter((customer) => {
   const status = getLoanStatus(customer, today);
   return reminderFilter === "overdue" ? status?.overdue : status?.group === reminderFilter;
 });
 const listCustomers = tab === "paidOff" ? paidOffCustomers : filteredLoans;
 const selected = selectedId ? customers.find((item) => item.id === selectedId) || null : null;
 const loanPager = usePagination(listCustomers, 10);
 const switchTab = (next) => {
 setTab(next);
 loanPager.setPage(1);
 };
 // Only while typing a brand-new customer into Add Loan — an existing account
 // picked from the dropdown is already the right one.
 const loanFormMatches = showLoanModal && !editingLoanId && !loanForm.id
 ? likelyExistingCustomers(customers, loanForm)
 : [];
 const loanFormCustomer = !editingLoanId && loanForm.id
 ? customers.find((c) => c.id === loanForm.id) || null
 : null;
 const visibleBills = useMemo(() => historyRangeInfo.error ? [] : filterLoanHistory(selected?.bills || [], historyRange), [selected?.bills, historyRange]);
 const visibleBorrowHistory = useMemo(() => historyRangeInfo.error ? [] : filterLoanHistory(selected?.borrowHistory || [], historyRange), [selected?.borrowHistory, historyRange]);
 const billsPager = usePagination(visibleBills, 8);
 useEffect(() => { billsPager.setPage(1); setExpandedBillId(null); }, [selectedId, historyRange]);
 const borrowCustomer = customers.find((c) => c.id === borrowForm.customerId) || null;
 const totalOutstanding = customers.reduce(
 (sum, c) => sum + Number(c.remainingLoan || 0), 0
 );

 const openAddCustomer = () => {
 setEditingCustomerId(null);
 setCustomerForm(emptyCustomerForm);
 setError(null);
 setShowCustomerModal(true);
 };
 const openEditCustomer = (customer) => {
 setEditingCustomerId(customer.id);
 setCustomerForm({ id: customer.id, name: customer.name, phone: customer.phone || "", phone2: customer.phone2 || "", location: customer.location || "" });
 setError(null);
 setShowCustomerModal(true);
 };
 const openAddLoan = () => {
 setEditingLoanId(null);
 setLoanForm(emptyLoanForm);
 setError(null);
 setShowLoanModal(true);
 };
 const openEditLoan = (customer) => {
 setEditingLoanId(customer.id);
 setLoanForm({
 id: customer.id, name: customer.name, phone: customer.phone || "", phone2: customer.phone2 || "",
 location: customer.location || "", amount: "",
 remainingLoan: String(customer.remainingLoan || 0),
 loanDueDate: customer.loanDueDate || "",
 });
 setError(null);
 setShowLoanModal(true);
 };

 const selectLoanCustomer = (customerId) => {
 const customer = customers.find((item) => item.id === customerId);
 if (!customer) { setLoanForm({ ...loanForm, id: customerId }); return; }
 setLoanForm({
 ...loanForm, id: customer.id, name: customer.name,
 phone: customer.phone || "", phone2: customer.phone2 || "", location: customer.location || "",
 // A paid-off customer's stored due date belongs to the loan they already
 // cleared; leave it blank so the new loan gets a fresh one.
 loanDueDate: Number(customer.remainingLoan || 0) > 0 ? customer.loanDueDate || "" : "",
 });
 };

 const handleCustomerSave = async () => {
 setSaving(true);
 setError(null);
 try {
 if (editingCustomerId) {
 await updateCustomer(editingCustomerId, customerForm);
 showSuccess("Customer updated successfully");
 } else {
 await addCustomer(customerForm);
 showSuccess("Customer added successfully");
 }
 setShowCustomerModal(false);
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to save customer.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 const handleLoanSave = async () => {
 setSaving(true);
 setError(null);
 try {
 if (editingLoanId) {
 await updateLoan(editingLoanId, loanForm);
 showSuccess("Loan updated successfully");
 } else {
 // A correction (editingLoanId set) isn't a hand-over of money, so it
 // doesn't offer a slip — only an actual new loan does.
 const updated = await addLoan(loanForm);
 showSuccess("Loan added successfully");
 setSlipTarget(updated);
 }
 setShowLoanModal(false);
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to save loan.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 const openPay = (customer) => {
 setPayTarget(customer);
 setPayForm({ amount: "", method: "cash", notes: "", date: new Date().toISOString().split("T")[0] });
 setError(null);
 };

 const handlePaySave = async () => {
 if (!payTarget) return;
 setSaving(true);
 setError(null);
 try {
 const updated = await recordLoanPayment(payTarget.id, payForm);
 showSuccess("Payment recorded successfully");
 setPayTarget(null);
 // bills[0] is the payment entry recordLoanPayment just pushed to the
 // front — it already carries previousLoan/paid/newLoan together, so the
 // slip can't disagree with what was actually recorded.
 setPaySlipTarget(updated);
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to record payment.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 const openAddMore = (customer) => {
 setAddMoreTarget(customer);
 setAddMoreForm({ amount: "", notes: "", date: new Date().toISOString().split("T")[0] });
 setError(null);
 };

 const handleAddMore = async () => {
 if (!addMoreTarget) return;
 setSaving(true);
 setError(null);
 try {
 const updated = await addLoanAmount(addMoreTarget.id, addMoreForm);
 showSuccess("Loan added successfully");
 setAddMoreTarget(null);
 setSlipTarget(updated);
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to add loan.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 const openEditEntry = (bill) => {
 setEditEntryTarget(bill);
 setEditEntryForm({ amount: String(bill.amountAdded ?? bill.total ?? ""), reason: "" });
 setError(null);
 };

 const handleEditEntry = async () => {
 if (!editEntryTarget || !selected) return;
 setSaving(true);
 setError(null);
 try {
 await editLoanEntry(selected.id, editEntryTarget.id, editEntryForm);
 setEditEntryTarget(null);
 showSuccess("Loan amount corrected — change recorded");
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to update loan amount.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 const openPayEdit = (bill) => {
 setPayEditTarget(bill);
 setPayEditForm({ amount: String(bill.paid ?? ""), method: bill.paymentMethod || "cash", reason: "" });
 setError(null);
 };

 const handlePayEdit = async () => {
 if (!payEditTarget || !selected) return;
 setSaving(true);
 setError(null);
 try {
 await editLoanPayment(selected.id, payEditTarget.id, payEditForm);
 setPayEditTarget(null);
 showSuccess("Payment corrected — change recorded");
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to update payment.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 const openDeleteEntry = (bill) => {
 setDeleteEntryTarget(bill);
 setDeleteEntryForm({ reason: "", confirm: "" });
 setError(null);
 };

 const handleDeleteEntry = async () => {
 if (!deleteEntryTarget || !selected) return;
 const isPaymentEntry = deleteEntryTarget.type === "Payment";
 setSaving(true);
 setError(null);
 try {
 if (isPaymentEntry) {
 await deleteLoanPayment(selected.id, deleteEntryTarget.id, deleteEntryForm);
 showSuccess("Payment deleted — amount added back to the loan");
 } else {
 await deleteLoanEntry(selected.id, deleteEntryTarget.id, deleteEntryForm);
 showSuccess("Loan deleted — amount taken off the balance");
 }
 setDeleteEntryTarget(null);
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to delete entry.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 const openBorrow = () => {
 setBorrowForm({ customerId: "", amount: "", notes: "", date: new Date().toISOString().split("T")[0] });
 setError(null);
 setShowBorrow(true);
 };

 const handleBorrowSave = async () => {
 if (!borrowForm.customerId) { setError("Select a customer."); return; }
 setSaving(true);
 setError(null);
 try {
 await recordCustomerBorrow(borrowForm.customerId, borrowForm);
 showSuccess("Borrowing recorded successfully");
 setShowBorrow(false);
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to record borrowing.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 const handleDeleteCustomer = async () => {
 if (!deleteTarget?.id) return;
 setSaving(true);
 setError(null);
 try {
 await deleteCustomer(deleteTarget.id);
 showSuccess("Customer deleted successfully");
 setDeleteTarget(null);
 } catch (err) {
 const message = err instanceof Error ? err.message : "Failed to delete customer.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 // Who deleted a history entry, when and why — shown in place of its action
 // buttons, so a deleted entry explains itself instead of silently vanishing.
 const deletionRecord = (bill) => (
 <div className="bg-red-50 border border-red-100 rounded-lg p-2.5 text-[11px] text-red-800">
 <p className="font-bold flex items-center gap-1"><Trash2 size={11} /> {tr("entryDeletedNote", "Deleted — no longer counted in the balance")}</p>
 <p className="text-red-700/80 mt-0.5">{bill.deletedBy || "—"} · {new Date(bill.deletedAt).toLocaleString("en-PK")}</p>
 {bill.deleteReason && <p className="italic mt-0.5">"{bill.deleteReason}"</p>}
 </div>
 );

 const paidOffBadge = (
 <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full">
 <CheckCircle size={12} /> {tr("paidOff", "Paid off")}
 </span>
 );

 // A returning customer is usually looked up by name on the Active tab, where
 // they no longer appear — point at the Paid off tab instead of a dead end.
 const emptyList = (
 <div className="py-12 px-4 text-center">
 <p className="text-gray-400 text-sm">
 {tab === "paidOff" ? tr("noPaidOff", "No paid-off customers.") : "No active loan customers."}
 </p>
 {tab === "active" && term && paidOffCustomers.length > 0 && (
 <button onClick={() => switchTab("paidOff")} className="mt-3 text-sm font-bold text-emerald-700 hover:underline">
 {paidOffCustomers.length} {tr("paidOffMatch", "paid-off customer(s) match")} — {tr("show", "Show")}
 </button>
 )}
 </div>
 );

 return (
 <div className="space-y-5">
 {/* ── Page header with green "money owed TO us" identity ── */}
 <div className="flex items-start justify-between flex-wrap gap-3">
 <div>
 <div className="flex items-center gap-2 mb-0.5">
 <div className="w-8 h-8 bg-emerald-100 rounded-xl flex items-center justify-center">
 <ArrowUpRight size={16} className="text-emerald-600" />
 </div>
 <h1 className="text-xl sm:text-2xl font-extrabold text-gray-900">{t("loans")}</h1>
 </div>
 <p className="text-xs sm:text-sm text-gray-400 ms-10">Money customers owe to the store</p>
 </div>
 {/* Full-width on a phone so neither label truncates */}
 <div className="flex gap-2 w-full sm:w-auto">
 {/* <button
 onClick={openAddCustomer}
 className="flex items-center gap-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 px-4 py-2.5 rounded-xl font-semibold text-sm transition-colors shadow-sm"
 >
 <Users size={17} />
 Add Customer
 </button> */}
 <button
 onClick={openBorrow}
 className="flex-1 sm:flex-initial justify-center flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm shadow-md shadow-purple-200 transition-all"
 >
 <ArrowDownLeft size={17} />
 {t("borrowFromCustomer")}
 </button>
 <button
 onClick={openAddLoan}
 className="flex-1 sm:flex-initial justify-center flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm shadow-md shadow-emerald-200 transition-all"
 >
 <Plus size={17} />
 Add Loan
 </button>
 </div>
 </div>

 {error && (
 <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
 {error}
 </div>
 )}

 {/* Stats. The money figure keeps a full row on a phone (it's the widest
 and the one that matters); the two counts share the row below it. */}
 <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
 <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100">
 <p className="text-xs sm:text-sm text-gray-500 font-medium">{t("outstanding")}</p>
 <p className="text-xl sm:text-2xl font-extrabold text-red-600 mt-1 tabular-nums" dir="ltr">PKR {money(totalOutstanding)}</p>
 </div>
 <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100">
 <p className="text-xs sm:text-sm text-gray-500 font-medium">Customers with Loans</p>
 <p className="text-xl sm:text-2xl font-extrabold text-amber-600 mt-1">{loanCustomers.length}</p>
 </div>
 <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100">
 <p className="text-xs sm:text-sm text-gray-500 font-medium">Total Customers</p>
 <p className="text-xl sm:text-2xl font-extrabold text-emerald-600 mt-1">{customers.length}</p>
 </div>
 </div>

 <LoanReminderSummary reminders={reminders} totalAccounts={customers.filter((c) => Number(c.remainingLoan) > 0).length} t={t} selected={reminderFilter} onSelect={(group) => {
   setSearchParams(group === "all" ? {} : { reminder: group });
   setTab("active");
   setSearch("");
   loanPager.setPage(1);
 }} />

 {/* Search */}
 <div className="relative">
 <Search size={16} className="absolute left-3.5 top-3.5 text-gray-400" />
 <input
 value={search}
 onChange={(e) => setSearch(e.target.value)}
 placeholder="Search customer by name, phone or ID"
 className="w-full pl-10 pr-3.5 py-3 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm"
 />
 </div>

 {/* Loan Accounts table */}
 <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
 <div className="p-4 border-b border-gray-100 flex items-center justify-between gap-3 flex-wrap">
 <h2 className="font-bold text-gray-700">Loan Accounts</h2>
 {/* Paid-off customers stay one tap away rather than vanishing, so a
 returning customer's new loan goes on their existing account. */}
 <div className="flex bg-gray-100 rounded-xl p-1 text-xs font-bold">
 {[
 { key: "active", label: tr("activeLoans", "Active"), count: loanCustomers.length, tone: "text-amber-700" },
 { key: "paidOff", label: tr("paidOff", "Paid off"), count: paidOffCustomers.length, tone: "text-emerald-700" },
 ].map(({ key, label, count, tone }) => (
 <button
 key={key}
 onClick={() => switchTab(key)}
 className={`px-3 py-1.5 rounded-lg transition-colors ${tab === key ? `bg-white shadow-sm ${tone}` : "text-gray-500 hover:text-gray-700"}`}
 >
 {label} <span className="tabular-nums">({count})</span>
 </button>
 ))}
 </div>
 </div>
 {/* Mobile: one card per account. A seven-column table only survives a
 phone as a horizontal scroll, which hides the money columns that are
 the entire point of this screen. */}
 <div className="lg:hidden divide-y divide-gray-50">
 {listCustomers.length === 0 ? (
 emptyList
 ) : tab === "paidOff" ? (
 loanPager.pageItems.map((customer) => (
 <div key={customer.id} className="p-4">
 <div className="flex items-start justify-between gap-3">
 <div className="min-w-0">
 <p className="font-semibold text-gray-800 truncate">{customer.name}</p>
 <p className="text-xs text-gray-400 font-mono truncate">{customer.id}</p>
 <p className="text-xs text-gray-500 mt-1">{[customer.phone, customer.phone2].filter(Boolean).join(" / ") || "—"}</p>
 {customer.location && <p className="text-xs text-gray-400 truncate">{displayText(customer.location)}</p>}
 </div>
 <div className="text-end flex-shrink-0">
 {paidOffBadge}
 <p className="text-[11px] text-gray-500 mt-1" dir="ltr">{t("totalPaid")}: PKR {money(customer.totalPaid)}</p>
 {lastActivityDate(customer) && <p className="text-[11px] text-gray-400">{tr("lastActivity", "Last activity")}: {lastActivityDate(customer)}</p>}
 </div>
 </div>
 <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-gray-100">
 <button onClick={() => openAddMore(customer)} className="flex-1 flex items-center justify-center gap-1 px-2 py-2.5 text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors text-xs font-bold"><PlusCircle size={14} /> {tr("startNewLoan", "New Loan")}</button>
 <button onClick={() => setSelectedId(customer.id)} className="flex-1 flex items-center justify-center gap-1 px-2 py-2.5 text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors text-xs font-bold"><Eye size={14} /> {t("viewHistory")}</button>
 </div>
 </div>
 ))
 ) : (
 loanPager.pageItems.map((customer) => (
 <div key={customer.id} className="p-4">
 <div className="flex items-start justify-between gap-3">
 <div className="min-w-0">
 <p className="font-semibold text-gray-800 truncate">{customer.name}</p>
 <p className="text-xs text-gray-400 font-mono truncate">{customer.id}</p>
 <p className="text-xs text-gray-500 mt-1">{[customer.phone, customer.phone2].filter(Boolean).join(" / ") || "—"}</p>
 {customer.location && <p className="text-xs text-gray-400 truncate">{displayText(customer.location)}</p>}
 </div>
 <div className="text-end flex-shrink-0">
 <p className="font-extrabold text-red-600 tabular-nums" dir="ltr">PKR {money(customer.remainingLoan)}</p>
 <p className="text-[11px] text-gray-400">of PKR {money(latestLoanAmount(customer))}</p>
 {customer.loanDueDate && <p className="text-[11px] text-gray-500 mt-0.5">Due {displayText(customer.loanDueDate)}</p>}
 <div className="mt-1"><LoanAgeBadge status={getLoanStatus(customer, today)} t={t} /></div>
 </div>
 </div>
 <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-gray-100">
 <button onClick={() => openAddMore(customer)} className="flex-1 flex items-center justify-center gap-1 px-2 py-2.5 text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors text-xs font-bold"><PlusCircle size={14} /> {t("addLoan")}</button>
 <button onClick={() => openPay(customer)} className="flex-1 flex items-center justify-center gap-1 px-2 py-2.5 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors text-xs font-bold"><Wallet size={14} /> {t("pay")}</button>
 <button onClick={() => setSelectedId(customer.id)} className="w-9 h-9 flex items-center justify-center text-sky-600 hover:bg-sky-50 rounded-lg transition-colors flex-shrink-0" title="View"><Eye size={15} /></button>
 <button onClick={() => openEditLoan(customer)} className="w-9 h-9 flex items-center justify-center text-amber-600 hover:bg-amber-50 rounded-lg transition-colors flex-shrink-0" title="Edit loan"><Pencil size={15} /></button>
 <button onClick={() => setDeleteTarget(customer)} className="w-9 h-9 flex items-center justify-center text-red-500 hover:bg-red-50 rounded-lg transition-colors flex-shrink-0" title="Delete"><Trash2 size={15} /></button>
 </div>
 </div>
 ))
 )}
 </div>

 <div className="hidden lg:block overflow-x-auto">
 <table className="w-full">
 <thead>
 <tr className="bg-gray-50 border-b border-gray-100 text-xs">
 {(tab === "paidOff"
 ? [t("customerName"), t("phone"), "Location", t("totalPaid"), tr("status", "Status"), tr("lastActivity", "Last activity"), t("actions")]
 : [t("customerName"), t("phone"), "Location", "Loan Amount", t("remainingAmount"), t("dueDate"), t("actions")]
 ).map((h) => (
 <th key={h} className="text-left py-3 px-4 font-bold text-gray-500 uppercase tracking-wide">{h}</th>
 ))}
 </tr>
 </thead>
 <tbody>
 {listCustomers.length === 0 ? (
 <tr><td colSpan={7}>{emptyList}</td></tr>
 ) : tab === "paidOff" ? (
 loanPager.pageItems.map((customer) => (
 <tr key={customer.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
 <td className="py-3 px-4">
 <p className="font-semibold text-gray-800">{customer.name}</p>
 <p className="text-xs text-gray-400 font-mono">{customer.id}</p>
 </td>
 <td className="py-3 px-4 text-gray-600">{[customer.phone, customer.phone2].filter(Boolean).join(" / ") || "—"}</td>
 <td className="py-3 px-4 text-gray-600">{displayText(customer.location)}</td>
 <td className="py-3 px-4 font-semibold text-emerald-700">PKR {money(customer.totalPaid)}</td>
 <td className="py-3 px-4">{paidOffBadge}</td>
 <td className="py-3 px-4 text-gray-500 text-sm">{displayText(lastActivityDate(customer))}</td>
 <td className="py-3 px-4">
 <div className="flex items-center gap-1.5">
 <button onClick={() => openAddMore(customer)} className="flex items-center gap-1 px-2.5 py-1.5 text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors text-xs font-bold" title="Start a new loan on this account"><PlusCircle size={14} /> {tr("startNewLoan", "New Loan")}</button>
 <button onClick={() => setSelectedId(customer.id)} className="p-1.5 text-sky-600 hover:bg-sky-50 rounded-lg transition-colors" title="View history"><Eye size={15} /></button>
 </div>
 </td>
 </tr>
 ))
 ) : (
 loanPager.pageItems.map((customer) => (
 <tr key={customer.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
 <td className="py-3 px-4">
 <p className="font-semibold text-gray-800">{customer.name}</p>
 <p className="text-xs text-gray-400 font-mono">{customer.id}</p>
 </td>
 <td className="py-3 px-4 text-gray-600">{[customer.phone, customer.phone2].filter(Boolean).join(" / ") || "—"}</td>
 <td className="py-3 px-4 text-gray-600">{displayText(customer.location)}</td>
 <td className="py-3 px-4 text-gray-700">PKR {money(latestLoanAmount(customer))}</td>
 <td className="py-3 px-4 font-extrabold text-red-600">PKR {money(customer.remainingLoan)}</td>
 <td className="py-3 px-4 text-gray-500 text-sm"><p>{displayText(customer.loanDueDate)}</p><div className="mt-1"><LoanAgeBadge status={getLoanStatus(customer, today)} t={t} /></div></td>
 <td className="py-3 px-4">
 <div className="flex items-center gap-1.5">
 <button onClick={() => openAddMore(customer)} className="flex items-center gap-1 px-2.5 py-1.5 text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors text-xs font-bold" title="Add more loan"><PlusCircle size={14} /> {t("addLoan")}</button>
 <button onClick={() => openPay(customer)} className="flex items-center gap-1 px-2.5 py-1.5 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors text-xs font-bold" title="Pay loan"><Wallet size={14} /> {t("pay")}</button>
 <button onClick={() => setSelectedId(customer.id)} className="p-1.5 text-sky-600 hover:bg-sky-50 rounded-lg transition-colors" title="View"><Eye size={15} /></button>
 <button onClick={() => openEditLoan(customer)} className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors" title="Edit loan"><Pencil size={15} /></button>
 <button onClick={() => setDeleteTarget(customer)} className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors" title="Delete"><Trash2 size={15} /></button>
 </div>
 </td>
 </tr>
 ))
 )}
 </tbody>
 </table>
 </div>
 <Pagination
 page={loanPager.page}
 totalPages={loanPager.totalPages}
 from={loanPager.from}
 to={loanPager.to}
 total={loanPager.total}
 onChange={loanPager.setPage}
 className="border-t border-gray-100"
 />
 </div>

 {/* ── Customer Modal ── */}
 {showCustomerModal && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6">
 <div className="flex items-center justify-between mb-5">
 <h2 className="text-xl font-extrabold text-gray-900">
 {editingCustomerId ? "Edit Customer" : "Add Customer"}
 </h2>
 <button onClick={() => setShowCustomerModal(false)} className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={18} /></button>
 </div>
 {error && <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3 py-2.5 mb-4">{error}</div>}
 <div className="space-y-4">
 {!editingCustomerId && (
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Customer ID</label>
 <input value={customerForm.id} onChange={(e) => setCustomerForm({ ...customerForm, id: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm" placeholder="Optional" />
 </div>
 )}
 {[{ label: "Name *", key: "name" }, { label: t("phone"), key: "phone" }, { label: t("phone2"), key: "phone2" }, { label: "Location", key: "location" }].map(({ label, key }) => (
 <div key={key}>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{label}</label>
 <input value={customerForm[key]} onChange={(e) => setCustomerForm({ ...customerForm, [key]: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm" />
 </div>
 ))}
 </div>
 <div className="flex gap-3 mt-6">
 <button onClick={() => setShowCustomerModal(false)} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">{t("cancel")}</button>
 <button onClick={handleCustomerSave} disabled={saving}
 className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white rounded-xl font-bold transition-colors">
 {saving ? "Saving…" : t("save")}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* ── Loan Modal ── */}
 {showLoanModal && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6 max-h-[92vh] overflow-y-auto">
 <div className="flex items-center justify-between mb-5">
 <h2 className="text-xl font-extrabold text-gray-900">{editingLoanId ? "Edit Loan" : "Add Loan"}</h2>
 <button onClick={() => setShowLoanModal(false)} className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={18} /></button>
 </div>
 {error && <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3 py-2.5 mb-4">{error}</div>}
 <div className="space-y-4">
 {!editingLoanId && (
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Existing Customer</label>
 <select value={loanForm.id} onChange={(e) => selectLoanCustomer(e.target.value)}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm">
 <option value="">New customer</option>
 {/* Name + phone + where the account stands, so a returning customer
 is recognisable here — the raw ID alone wasn't. */}
 {customers.map((c) => (
 <option key={c.id} value={c.id}>
 {c.name}{c.phone ? ` · ${c.phone}` : ""}
 {Number(c.remainingLoan || 0) > 0 ? ` — owes PKR ${money(c.remainingLoan)}` : isPaidOff(c) ? ` — ${tr("paidOff", "Paid off")}` : ""}
 </option>
 ))}
 </select>
 {loanFormCustomer && isPaidOff(loanFormCustomer) && (
 <p className="mt-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
 {tr("newLoanSameAccount", "All previous loans were paid. This starts a new loan on the same account, so their full history stays together.")}
 </p>
 )}
 </div>
 )}
 {[
 { label: "Name *", key: "name", type: "text" },
 { label: t("phone"), key: "phone", type: "tel" },
 { label: t("phone2"), key: "phone2", type: "tel" },
 { label: "Location", key: "location", type: "text" },
 { label: editingLoanId ? "Remaining Balance *" : "Loan Amount *", key: editingLoanId ? "remainingLoan" : "amount", type: "number" },
 { label: "Due Date", key: "loanDueDate", type: "date" },
 ].map(({ label, key, type }) => (
 <div key={key}>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{label}</label>
 <input type={type} value={loanForm[key]} onChange={(e) => setLoanForm({ ...loanForm, [key]: e.target.value })}
 min={type === "number" ? "0" : undefined}
 placeholder={key === "loanDueDate" ? "Auto-generates if blank" : undefined}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm" />
 {/* Right under name/phone, while they're being typed: a returning
 customer should get their loan on the account they already have,
 not a second one that splits their history. */}
 {key === "phone" && loanFormMatches.length > 0 && (
 <div className="mt-2 bg-amber-50 border border-amber-200 rounded-xl p-3">
 <p className="text-xs font-bold text-amber-800 flex items-center gap-1.5"><AlertTriangle size={13} /> {tr("existingCustomerFound", "This customer may already exist")}</p>
 <p className="text-[11px] text-amber-700 mt-0.5 mb-2">{tr("existingCustomerHint", "Add the loan to their existing account to keep all their history in one place.")}</p>
 <div className="space-y-1.5">
 {loanFormMatches.map((c) => (
 <div key={c.id} className="flex items-center justify-between gap-2 bg-white border border-amber-100 rounded-lg px-2.5 py-2">
 <div className="min-w-0">
 <p className="text-sm font-semibold text-gray-800 truncate">{c.name}</p>
 <p className="text-[11px] text-gray-500 truncate">
 {displayText(c.phone)} · {Number(c.remainingLoan || 0) > 0 ? <span className="text-red-600 font-semibold">owes PKR {money(c.remainingLoan)}</span> : isPaidOff(c) ? <span className="text-emerald-700 font-semibold">{tr("paidOff", "Paid off")}</span> : "—"}
 </p>
 </div>
 <button type="button" onClick={() => selectLoanCustomer(c.id)} className="flex-shrink-0 px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold">
 {tr("useThisAccount", "Use this account")}
 </button>
 </div>
 ))}
 </div>
 </div>
 )}
 </div>
 ))}
 </div>
 <div className="flex gap-3 mt-6">
 <button onClick={() => setShowLoanModal(false)} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">{t("cancel")}</button>
 <button onClick={handleLoanSave} disabled={saving}
 className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white rounded-xl font-bold transition-colors">
 {saving ? "Saving…" : t("save")}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* ── View Modal ── */}
 {selected && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg p-4 sm:p-6 max-h-[92vh] overflow-y-auto">
 <div className="flex items-start justify-between gap-3 mb-5">
 <div>
 <h2 className="text-xl font-extrabold text-gray-900">{selected.name}</h2>
 <p className="text-gray-400 text-sm mt-0.5">{selected.id} · {([selected.phone, selected.phone2].filter(Boolean).join(" / ") || "—")} · {displayText(selected.location)}</p>
 </div>
 <div className="flex items-center gap-2">
 <button onClick={() => { setSelectedId(null); setExpandedBillId(null); }} className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={18} /></button>
 </div>
 </div>

 <LoanHistoryFilters key={selected.id} range={historyRange} onChange={setHistoryRange}
 onPrint={() => { if (!historyRangeInfo.error) printThermal("loan-print-area"); }}
 onShare={() => openStatementShare(selected)} onPrintBalance={() => printThermal("loan-balance-print-area")} />

 {/* Printable + shareable loan statement (80mm thermal). Parked off-screen
 rather than `hidden`: the share path rasterises this node, which needs a
 real layout box. See PrintArea. */}
 {!historyRangeInfo.error && <PrintArea id="loan-print-area" isRTL={isRTL}>
 <LoanStatementBody
 customer={selected}
 storeInfo={storeInfo}
 printerSettings={printerSettings}
 t={t}
 isRTL={isRTL}
 dateRange={historyRange}
 />
 </PrintArea>}
 <PrintArea id="loan-balance-print-area" isRTL={isRTL}>
 <LoanStatementBody customer={selected} storeInfo={storeInfo} printerSettings={printerSettings} t={t} isRTL={isRTL} balanceOnly />
 </PrintArea>
 <div className="grid grid-cols-2 gap-3 mb-5">
 <div className="bg-emerald-50 rounded-2xl p-3 text-center">
 <p className="text-xl font-extrabold text-emerald-600">PKR {money(selected.totalPaid)}</p>
 <p className="text-xs text-gray-500">{t("totalPaid")}</p>
 </div>
 <div className="bg-red-50 rounded-2xl p-3 text-center">
 <p className="text-xl font-extrabold text-red-600">PKR {money(selected.remainingLoan)}</p>
 <p className="text-xs text-gray-500">{t("remainingAmount")}</p>
 </div>
 </div>
 {Number(selected.remainingLoan || 0) > 0 ? (
 <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 mb-5 flex items-center gap-2">
 <CreditCard size={15} className="text-amber-600" />
 <p className="text-sm text-amber-800">Due Date: <span className="font-bold">{displayText(selected.loanDueDate)}</span></p>
 <LoanAgeBadge status={getLoanStatus(selected, today)} t={t} />
 </div>
 ) : (
 // Nothing owed: the stored due date belongs to a loan that's already
 // cleared. Offer the next loan on this same account instead.
 <div className="bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-3 mb-5 flex items-center justify-between gap-3">
 <p className="text-sm text-emerald-800 flex items-center gap-2"><CheckCircle size={15} className="text-emerald-600 flex-shrink-0" /> {tr("allLoansPaid", "All loans paid off")}</p>
 <button onClick={() => openAddMore(selected)} className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1.5 text-red-700 bg-white border border-red-100 hover:bg-red-50 rounded-lg transition-colors text-xs font-bold"><PlusCircle size={14} /> {tr("startNewLoan", "New Loan")}</button>
 </div>
 )}
 <div className="flex items-center justify-between gap-2 mb-3"><h3 className="font-bold text-gray-700">{t("paymentHistory")}</h3><span className="text-xs text-gray-500">{t("matchingHistory", { count: visibleBills.length })}</span></div>
 <div className="space-y-2 max-h-60 overflow-y-auto">
 {visibleBills.length === 0 ? (
 <p className="text-center py-8 text-gray-400 text-sm">{historyRangeInfo.error ? t(historyRangeInfo.error) : historyRangeInfo.active ? t("noHistoryInRange") : t("noLoanHistory")}</p>
 ) : (
 billsPager.pageItems.map((bill) => {
 const type = bill.type || "Bill";
 const isPayment = type === "Payment";
 const isReturn = type === "Return";
 const isLoanAdd = type === "Loan Added" || type === "Manual Loan";
 const label = isPayment ? t("payment") : isReturn ? t("returnLabel") : isLoanAdd ? (t("loanAdded") || "Loan Added") : bill.billNumber != null ? `${t("bill")} #${bill.billNumber}` : `${t("bill")} #${String(bill.id).slice(0, 8)}`;
 const expanded = expandedBillId === bill.id;
 const items = Array.isArray(bill.items) ? bill.items : [];
 const badgeCls = isPayment ? "bg-emerald-100 text-emerald-700" : isReturn ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700";
 const isDeleted = Boolean(bill.deletedAt);
 return (
 <div key={bill.id} className="bg-gray-50 rounded-xl overflow-hidden">
 <button onClick={() => setExpandedBillId(expanded ? null : bill.id)} className="w-full flex items-center justify-between p-3 text-left hover:bg-gray-100 transition-colors">
 <div className="min-w-0">
 <p className="font-semibold text-gray-800 flex items-center gap-2">
 {label}
 {(isPayment || isReturn || isLoanAdd) && (
 <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${badgeCls}`}>
 {isPayment ? t("payment") : isReturn ? t("returnLabel") : (t("loanAdded") || "Loan Added")}
 </span>
 )}
 {isDeleted && (
 <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-gray-200 text-gray-600">{tr("deleted", "Deleted")}</span>
 )}
 </p>
 <p className="text-xs text-gray-400">{displayText(bill.date)}{bill.notes ? ` · ${bill.notes}` : ""}</p>
 </div>
 <div className="flex items-center gap-2 flex-shrink-0">
 <div className="text-right">
 {isPayment ? (
 <p className={`font-bold ${isDeleted ? "text-gray-400 line-through" : "text-emerald-600"}`}>- PKR {money(bill.paid)}</p>
 ) : isReturn ? (
 <p className="font-bold text-amber-600">- PKR {money(bill.loanAdjustment ?? bill.refundTotal)}</p>
 ) : isLoanAdd ? (
 <p className={`font-bold ${isDeleted ? "text-gray-400 line-through" : "text-red-600"}`}>+ PKR {money(bill.amountAdded ?? bill.total)}</p>
 ) : (
 <>
 <p className="font-bold text-gray-800">PKR {money(bill.total)}</p>
 {Number(bill.remaining || 0) > 0 && (
 <p className="text-xs text-red-500">{t("remaining")}: PKR {money(bill.remaining)}</p>
 )}
 </>
 )}
 </div>
 <ChevronDown size={16} className={`text-gray-400 transition-transform ${expanded ? "rotate-180" : ""}`} />
 </div>
 </button>

 {expanded && (
 <div className="px-3 pb-3 border-t border-gray-200 pt-2.5 space-y-2.5">
 {isSaleHistoryEntry(bill) && <button type="button" onClick={() => setBillReceiptTarget({ customer: selected, entry: bill })}
 className="w-full flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white hover:bg-emerald-50 text-emerald-800 px-3 py-3 text-sm font-bold">
 <Printer size={15} /><Share2 size={15} />{t("printShareHistoryReceipt")}
 </button>}
 <div className="grid grid-cols-2 gap-2 text-xs">
 <div><span className="text-gray-400">Type</span><p className="font-semibold text-gray-700">{label}</p></div>
 <div><span className="text-gray-400">{t("date")}</span><p className="font-semibold text-gray-700">{displayText(bill.date)}</p></div>
 {bill.billNumber != null && <div><span className="text-gray-400">{t("billNo") || "Bill No"}</span><p className="font-semibold text-gray-700">#{bill.billNumber}</p></div>}
 {bill.paymentMethod && <div><span className="text-gray-400">{t("paymentMethod")}</span><p className="font-semibold text-gray-700 capitalize">{bill.paymentMethod}</p></div>}
 {(bill.previousLoan != null && bill.newLoan != null) && (
 <div className="col-span-2"><span className="text-gray-400">{t("loan") || "Loan"}</span><p className="font-semibold text-gray-700" dir="ltr">PKR {money(bill.previousLoan)} → PKR {money(bill.newLoan)}</p></div>
 )}
 {bill.notes && <div className="col-span-2"><span className="text-gray-400">{t("notes")}</span><p className="font-semibold text-gray-700">{bill.notes}</p></div>}
 </div>

 {items.length > 0 ? (
 <div className="overflow-x-auto">
 <table className="w-full text-xs min-w-[260px]">
 <thead>
 <tr className="text-gray-400 border-b border-gray-200">
 <th className="text-left py-1 font-semibold">{t("item")}</th>
 <th className="text-center py-1 font-semibold">{t("qty")}</th>
 <th className="text-right py-1 font-semibold">{t("price")}</th>
 <th className="text-right py-1 font-semibold">{t("total")}</th>
 </tr>
 </thead>
 <tbody>
 {items.map((it, i) => (
 <tr key={i} className="border-b border-gray-100">
 <td className="py-1 text-gray-700">{it.name}{it.kind === "cotton" ? " (Cotton)" : ""}{it.measureLabel ? ` (${it.measureLabel})` : ""}</td>
 <td className="py-1 text-center text-gray-600" dir="ltr">{it.qty}</td>
 <td className="py-1 text-right text-gray-600" dir="ltr">{money(it.price)}</td>
 <td className="py-1 text-right font-semibold text-gray-800" dir="ltr">{money((Number(it.price) || 0) * (Number(it.qty) || 0))}</td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 ) : (
 <p className="text-xs text-gray-400 italic">{isPayment ? "Direct payment — no items" : isLoanAdd ? "Loan added directly — no items" : isReturn ? "" : "No item details"}</p>
 )}

 {!isPayment && !isLoanAdd && !isReturn && (
 <div className="text-xs space-y-0.5 border-t border-gray-200 pt-2">
 {Number(bill.subtotal || 0) > 0 && <div className="flex justify-between"><span className="text-gray-500">{t("subtotal")}</span><span className="font-semibold" dir="ltr">PKR {money(bill.subtotal)}</span></div>}
 {Number(bill.discount || 0) > 0 && <div className="flex justify-between"><span className="text-gray-500">{t("discount")}</span><span className="font-semibold text-gray-700" dir="ltr">- PKR {money(bill.discount)}</span></div>}
 {Array.isArray(bill.expenses) && bill.expenses.length > 0
 ? bill.expenses.map((ex, i) => <div key={i} className="flex justify-between"><span className="text-gray-500">{ex.label || t("expenses")}</span><span className="font-semibold text-gray-700" dir="ltr">+ PKR {money(ex.amount)}</span></div>)
 : Number(bill.expense || 0) > 0 && <div className="flex justify-between"><span className="text-gray-500">{bill.expenseLabel || t("expenses")}</span><span className="font-semibold text-gray-700" dir="ltr">+ PKR {money(bill.expense)}</span></div>}
 {Number(bill.previousBalance || 0) > 0 && <div className="flex justify-between"><span className="text-gray-500">{t("previousLoan") || "Previous Loan"}</span><span className="font-semibold text-amber-600" dir="ltr">+ PKR {money(bill.previousBalance)}</span></div>}
 <div className="flex justify-between border-t border-gray-200 pt-1 mt-1"><span className="text-gray-600 font-bold">{t("totalPayable") || t("total")}</span><span className="font-extrabold text-gray-900" dir="ltr">PKR {money(bill.total)}</span></div>
 <div className="flex justify-between"><span className="text-gray-500">{t("paid")}</span><span className="font-semibold text-emerald-600" dir="ltr">PKR {money(bill.paid)}</span></div>
 {Number(bill.change || 0) > 0 && <div className="flex justify-between"><span className="text-gray-500">{t("changeReturned") || "Change Returned"}</span><span className="font-semibold text-emerald-600" dir="ltr">PKR {money(bill.change)}</span></div>}
 {Number(bill.remaining || 0) > 0 && <div className="flex justify-between"><span className="text-gray-500">{t("remaining")}</span><span className="font-semibold text-red-500" dir="ltr">PKR {money(bill.remaining)}</span></div>}
 </div>
 )}

 {/* Correct a wrongly-keyed loan amount, or delete a loan entered by
 mistake. Every change is logged below. */}
 {isLoanAdd && (
 <div className="border-t border-gray-200 pt-2.5 space-y-2">
 {isDeleted ? (
 deletionRecord(bill)
 ) : (
 <div className="flex items-center justify-between gap-2 flex-wrap">
 <span className="text-xs text-gray-500">{t("loanAmount")}: <span className="font-bold text-gray-800" dir="ltr">PKR {money(bill.amountAdded ?? bill.total)}</span></span>
 <div className="flex items-center gap-1.5">
 <button onClick={() => openEditEntry(bill)} className="flex items-center gap-1 px-2.5 py-1.5 text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors text-xs font-bold"><Pencil size={12} /> {t("editAmount") || "Edit amount"}</button>
 <button onClick={() => openDeleteEntry(bill)} className="flex items-center gap-1 px-2.5 py-1.5 text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors text-xs font-bold"><Trash2 size={12} /> {tr("deleteLoan", "Delete loan")}</button>
 </div>
 </div>
 )}
 <AuditTrail edits={bill.edits} t={t} />
 </div>
 )}

 {/* Correct or delete a recorded repayment. Both open a confirm
 step with a mandatory reason; the entry keeps who/when/why. */}
 {isPayment && (
 <div className="border-t border-gray-200 pt-2.5 space-y-2">
 {isDeleted ? (
 deletionRecord(bill)
 ) : (
 <div className="flex items-center justify-end gap-1.5">
 <button onClick={() => openPayEdit(bill)} className="flex items-center gap-1 px-2.5 py-1.5 text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors text-xs font-bold"><Pencil size={12} /> {tr("editPayment", "Edit payment")}</button>
 <button onClick={() => openDeleteEntry(bill)} className="flex items-center gap-1 px-2.5 py-1.5 text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors text-xs font-bold"><Trash2 size={12} /> {tr("deletePayment", "Delete payment")}</button>
 </div>
 )}
 <AuditTrail edits={bill.edits} t={t} />
 </div>
 )}
 </div>
 )}
 </div>
 );
 })
 )}
 </div>
 <Pagination page={billsPager.page} totalPages={billsPager.totalPages} from={billsPager.from} to={billsPager.to} total={billsPager.total} onChange={billsPager.setPage} />
 </div>

 {/* Store credit: money the store owes this customer (overpayments,
 manual borrowings, spent back against later bills). */}
 {(Number(selected.borrowedBalance || 0) > 0 || (selected.borrowHistory || []).length > 0) && (
 <div className="mt-6">
 <div className="flex items-center justify-between mb-3">
 <h3 className="font-bold text-gray-700 flex items-center gap-1.5"><Wallet size={15} className="text-purple-600" /> {t("borrowedBalance")}</h3>
 <span className="font-extrabold text-purple-600">PKR {money(selected.borrowedBalance)}</span>
 </div>
 <div className="space-y-2 max-h-56 overflow-y-auto">
 {visibleBorrowHistory.length === 0 ? (
 <p className="text-center py-6 text-gray-400 text-sm">{historyRangeInfo.active ? t("noHistoryInRange") : t("noLoanHistory")}</p>
 ) : (
 visibleBorrowHistory.map((entry) => {
 const isCredit = Number(entry.amount || 0) >= 0;
 return (
 <div key={entry.id} className="bg-purple-50/60 border border-purple-100 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2">
 <div className="min-w-0">
 <p className="font-semibold text-gray-800 text-sm">{entry.type || "Borrow"}{entry.billNumber != null ? ` · Bill #${entry.billNumber}` : ""}</p>
 <p className="text-xs text-gray-400">{displayText(entry.date)}{entry.by ? ` · ${entry.by}` : ""}{entry.notes ? ` · ${entry.notes}` : ""}</p>
 </div>
 <div className="text-right flex-shrink-0">
 <p className={`font-bold ${isCredit ? "text-purple-600" : "text-gray-700"}`} dir="ltr">{isCredit ? "+" : "-"} PKR {money(Math.abs(Number(entry.amount || 0)))}</p>
 <p className="text-[11px] text-gray-400" dir="ltr">Bal: PKR {money(entry.balanceAfter)}</p>
 </div>
 </div>
 );
 })
 )}
 </div>
 </div>
 )}
 </div>
 )}

 {/* ── Delete Modal ── */}
 {deleteTarget && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6">
 <div className="flex flex-col items-center text-center mb-5">
 <div className="w-14 h-14 bg-red-50 rounded-2xl flex items-center justify-center mb-3">
 <AlertTriangle size={28} className="text-red-500" />
 </div>
 <h2 className="text-xl font-extrabold text-gray-900 mb-1">Delete Customer</h2>
 <p className="text-gray-500 text-sm">The customer moves to Deleted Customers and can be restored for 60 days, after which it's removed permanently.</p>
 </div>
 <div className="bg-gray-50 rounded-xl p-4 mb-5 space-y-2 text-sm">
 <div className="flex justify-between">
 <span className="text-gray-500">Customer</span>
 <span className="font-semibold">{deleteTarget.name}</span>
 </div>
 <div className="flex justify-between">
 <span className="text-gray-500">Outstanding</span>
 <span className="font-extrabold text-red-600">PKR {money(deleteTarget.remainingLoan)}</span>
 </div>
 </div>
 <div className="flex gap-3">
 <button onClick={() => setDeleteTarget(null)} className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition">{t("cancel")}</button>
 <button onClick={handleDeleteCustomer} disabled={saving}
 className="flex-1 py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 disabled:bg-gray-300 transition">
 {saving ? "Deleting…" : t("delete")}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* ── Pay Loan Modal ── */}
 {payTarget && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6">
 <div className="flex items-center justify-between mb-1">
 <h2 className="text-xl font-extrabold text-gray-900">{t("payLoan")}</h2>
 <button onClick={() => setPayTarget(null)} className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={18} /></button>
 </div>
 <p className="text-sm text-gray-400 mb-4">{payTarget.name} · {([payTarget.phone, payTarget.phone2].filter(Boolean).join(" / ") || "—")}</p>
 <div className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-4 flex justify-between items-center">
 <span className="text-sm text-gray-600">{t("remainingAmount")}</span>
 <span className="font-extrabold text-red-600">PKR {money(payTarget.remainingLoan)}</span>
 </div>
 {error && <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3 py-2.5 mb-4">{error}</div>}
 <div className="space-y-4">
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("paymentAmount")} *</label>
 <input type="number" min="0" max={payTarget.remainingLoan} value={payForm.amount}
 onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm" />
 </div>
 <div className="grid grid-cols-2 gap-3">
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("paymentMethod")}</label>
 <select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm">
 <option value="cash">{t("cash")}</option>
 <option value="card">{t("card")}</option>
 <option value="bank">{t("bank")}</option>
 </select>
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("dueDate") === "dueDate" ? "Date" : "Date"}</label>
 <input type="date" value={payForm.date} onChange={(e) => setPayForm({ ...payForm, date: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm" />
 </div>
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("notes")}</label>
 <input value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none text-sm" />
 </div>
 </div>
 <div className="flex gap-3 mt-6">
 <button onClick={() => setPayTarget(null)} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">{t("cancel")}</button>
 <button onClick={handlePaySave} disabled={saving}
 className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white rounded-xl font-bold transition-colors">
 {saving ? "Saving…" : t("addPayment")}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* ── Add More Loan Modal ── */}
 {addMoreTarget && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6">
 <div className="flex items-center justify-between mb-1">
 <h2 className="text-xl font-extrabold text-gray-900">{Number(addMoreTarget.remainingLoan || 0) > 0 ? t("addLoan") : tr("startNewLoan", "New Loan")}</h2>
 <button onClick={() => setAddMoreTarget(null)} className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={18} /></button>
 </div>
 <p className="text-sm text-gray-400 mb-4">{addMoreTarget.name} · {([addMoreTarget.phone, addMoreTarget.phone2].filter(Boolean).join(" / ") || "—")}</p>
 <div className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-4 flex justify-between items-center">
 <span className="text-sm text-gray-600">{t("remainingAmount")}</span>
 <span className="font-extrabold text-red-600">PKR {money(addMoreTarget.remainingLoan)}</span>
 </div>
 {Number(addMoreTarget.remainingLoan || 0) <= 0 && (
 <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2.5 mb-4">
 {tr("newLoanSameAccount", "All previous loans were paid. This starts a new loan on the same account, so their full history stays together.")}
 </p>
 )}
 {error && <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3 py-2.5 mb-4">{error}</div>}
 <div className="space-y-4">
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("loanAmount")} *</label>
 <input type="number" min="0" value={addMoreForm.amount}
 onChange={(e) => setAddMoreForm({ ...addMoreForm, amount: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-red-500 focus:outline-none text-sm" />
 </div>
 {Number(addMoreForm.amount) > 0 && (
 <div className="bg-gray-50 rounded-xl p-3 text-sm flex justify-between">
 <span className="text-gray-500">New balance</span>
 <span className="font-extrabold text-red-600" dir="ltr">PKR {money(Number(addMoreTarget.remainingLoan) + Number(addMoreForm.amount || 0))}</span>
 </div>
 )}
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Date</label>
 <input type="date" value={addMoreForm.date} onChange={(e) => setAddMoreForm({ ...addMoreForm, date: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-red-500 focus:outline-none text-sm" />
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("notes")}</label>
 <input value={addMoreForm.notes} onChange={(e) => setAddMoreForm({ ...addMoreForm, notes: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-red-500 focus:outline-none text-sm" />
 </div>
 </div>
 <div className="flex gap-3 mt-6">
 <button onClick={() => setAddMoreTarget(null)} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">{t("cancel")}</button>
 <button onClick={handleAddMore} disabled={saving}
 className="flex-1 py-3 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white rounded-xl font-bold transition-colors">
 {saving ? "Saving…" : t("addLoan")}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* ── Loan slip: offered right after a loan is handed over ──
 Deliberately just the three numbers that matter to the person being
 handed money — no itemized payment history, unlike the full statement
 printed from the View modal. */}
 {slipTarget && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-4 sm:p-6 text-center">
 <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center mx-auto mb-3">
 <Printer size={22} className="text-emerald-600" />
 </div>
 <h2 className="text-lg font-extrabold text-gray-900 mb-1">Loan given to {slipTarget.name}</h2>
 <p className="text-sm text-gray-400 mb-4">Print a slip for the customer's record?</p>
 <div className="bg-gray-50 rounded-2xl p-4 mb-5 space-y-2 text-sm text-left">
 <div className="flex justify-between">
 <span className="text-gray-500">Total Loan Amount</span>
 <span className="font-extrabold text-gray-900" dir="ltr">PKR {money(Number(slipTarget.totalPaid || 0) + Number(slipTarget.remainingLoan || 0))}</span>
 </div>
 <div className="flex justify-between">
 <span className="text-gray-500">{t("totalPaid")}</span>
 <span className="font-bold text-emerald-600" dir="ltr">PKR {money(slipTarget.totalPaid)}</span>
 </div>
 <div className="flex justify-between border-t border-gray-200 pt-2">
 <span className="text-gray-600 font-semibold">{t("remainingAmount")}</span>
 <span className="font-extrabold text-red-600" dir="ltr">PKR {money(slipTarget.remainingLoan)}</span>
 </div>
 </div>
 <div className="space-y-2">
 <div className="grid grid-cols-2 gap-3">
 <button
 onClick={() => printThermal("loan-slip-print-area")}
 className="flex items-center justify-center gap-1.5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition-colors"
 >
 <Printer size={15} /> {t("print")}
 </button>
 <button
 onClick={() => openLoanSlipShare(slipTarget)}
 className="flex items-center justify-center gap-1.5 py-3 bg-white border border-gray-200 hover:bg-gray-50 text-gray-800 rounded-xl font-bold transition-colors"
 >
 <Share2 size={15} /> {tr("share", "Share")}
 </button>
 </div>
 <button onClick={() => setSlipTarget(null)} className="w-full py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">Not now</button>
 </div>
 </div>
 </div>
 )}

 {/* Hidden printable loan slip (80mm thermal) — customer metadata and the
 three headline figures only. */}
 {slipTarget && (
 <PrintArea id="loan-slip-print-area" isRTL={isRTL}>
 <div dir={isRTL ? "rtl" : "ltr"} className={`text-[13px] text-black leading-snug ${isRTL ? "font-[Noto_Sans_Arabic,sans-serif]" : ""}`}>
 <div className="text-center mb-1">
 <p className="text-[19px] font-extrabold text-black tracking-tight">{storeInfo?.name}</p>
 {storeInfo?.address && <p className="text-[12px] font-semibold text-black">{storeInfo.address}</p>}
 {storeInfo?.phone && <p className="text-[12px] font-semibold text-black">{t("tel")}: <span dir="ltr">{storeInfo.phone}</span></p>}
 {printerSettings.header && <p className="text-[12px] font-semibold text-black mt-1">{printerSettings.header}</p>}
 </div>
 <div className="border-t-2 border-black" />
 <p className="text-center text-[14px] font-extrabold text-black py-1">{t("loanSlip") || "Loan Receipt"}</p>
 <div className="border-t-2 border-black" />
 <table className="w-full text-[13px] font-semibold leading-tight my-1"><tbody>
 <tr><td className={startAlign}>{t("customerName")}</td><td className={`${endAlign} font-extrabold`}>{slipTarget.name}</td></tr>
 <tr><td className={startAlign}>{t("phone")}</td><td className={endAlign} dir="ltr">{([slipTarget.phone, slipTarget.phone2].filter(Boolean).join(" / ") || "—")}</td></tr>
 {slipTarget.location && <tr><td className={startAlign}>{t("location") || "Location"}</td><td className={endAlign}>{displayText(slipTarget.location)}</td></tr>}
 <tr><td className={startAlign}>{t("date")}</td><td className={endAlign} dir="ltr">{new Date().toLocaleDateString("en-PK")}</td></tr>
 </tbody></table>
 <div className="border-t-2 border-black" />
 <table className="w-full text-[13px] font-bold leading-tight my-1"><tbody>
 <tr><td className={startAlign}>Total Loan Amount</td><td className={endAlign} dir="ltr">PKR {money(Number(slipTarget.totalPaid || 0) + Number(slipTarget.remainingLoan || 0))}</td></tr>
 <tr><td className={startAlign}>{t("totalPaid")}</td><td className={endAlign} dir="ltr">PKR {money(slipTarget.totalPaid)}</td></tr>
 <tr className="text-[15px]"><td className={startAlign}>{t("remainingAmount")}</td><td className={endAlign} dir="ltr">PKR {money(slipTarget.remainingLoan)}</td></tr>
 </tbody></table>
 <div className="border-t-2 border-black mt-2 pt-1.5 text-center"><p className="text-[13px] font-bold text-black">{printerSettings.footer || t("thankYou")}</p></div>
 </div>
 </PrintArea>
 )}

 {/* ── Payment slip: offered right after a payment is recorded ──
 The other direction of the loan slip above — same three-figure shape,
 read straight off the payment entry recordLoanPayment just wrote, so it
 can never disagree with what was actually recorded. */}
 {paySlipTarget && (() => {
 const entry = paySlipTarget.bills?.[0] || {};
 return (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-4 sm:p-6 text-center">
 <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center mx-auto mb-3">
 <Printer size={22} className="text-emerald-600" />
 </div>
 <h2 className="text-lg font-extrabold text-gray-900 mb-1">Payment received from {paySlipTarget.name}</h2>
 <p className="text-sm text-gray-400 mb-4">Print a receipt for the customer?</p>
 <div className="bg-gray-50 rounded-2xl p-4 mb-5 space-y-2 text-sm text-left">
 <div className="flex justify-between">
 <span className="text-gray-500">Previous Remaining</span>
 <span className="font-semibold text-gray-700" dir="ltr">PKR {money(entry.previousLoan)}</span>
 </div>
 <div className="flex justify-between">
 <span className="text-gray-500">Amount Paid</span>
 <span className="font-bold text-emerald-600" dir="ltr">− PKR {money(entry.paid)}</span>
 </div>
 <div className="flex justify-between border-t border-gray-200 pt-2">
 <span className="text-gray-600 font-semibold">{t("remainingAmount")}</span>
 <span className="font-extrabold text-red-600" dir="ltr">PKR {money(entry.newLoan)}</span>
 </div>
 </div>
 <div className="space-y-2">
 <div className="grid grid-cols-2 gap-3">
 <button
 onClick={() => printThermal("payment-slip-print-area")}
 className="flex items-center justify-center gap-1.5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition-colors"
 >
 <Printer size={15} /> {t("print")}
 </button>
 <button
 onClick={() => openPaymentSlipShare(paySlipTarget)}
 className="flex items-center justify-center gap-1.5 py-3 bg-white border border-gray-200 hover:bg-gray-50 text-gray-800 rounded-xl font-bold transition-colors"
 >
 <Share2 size={15} /> {tr("share", "Share")}
 </button>
 </div>
 <button onClick={() => setPaySlipTarget(null)} className="w-full py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">Not now</button>
 </div>
 </div>
 </div>
 );
 })()}

 {/* Hidden printable payment receipt (80mm thermal). */}
 {paySlipTarget && (() => {
 const entry = paySlipTarget.bills?.[0] || {};
 return (
 <PrintArea id="payment-slip-print-area" isRTL={isRTL}>
 <div dir={isRTL ? "rtl" : "ltr"} className={`text-[13px] text-black leading-snug ${isRTL ? "font-[Noto_Sans_Arabic,sans-serif]" : ""}`}>
 <div className="text-center mb-1">
 <p className="text-[19px] font-extrabold text-black tracking-tight">{storeInfo?.name}</p>
 {storeInfo?.address && <p className="text-[12px] font-semibold text-black">{storeInfo.address}</p>}
 {storeInfo?.phone && <p className="text-[12px] font-semibold text-black">{t("tel")}: <span dir="ltr">{storeInfo.phone}</span></p>}
 {printerSettings.header && <p className="text-[12px] font-semibold text-black mt-1">{printerSettings.header}</p>}
 </div>
 <div className="border-t-2 border-black" />
 <p className="text-center text-[14px] font-extrabold text-black py-1">{t("paymentReceipt") || "Payment Receipt"}</p>
 <div className="border-t-2 border-black" />
 <table className="w-full text-[13px] font-semibold leading-tight my-1"><tbody>
 <tr><td className={startAlign}>{t("customerName")}</td><td className={`${endAlign} font-extrabold`}>{paySlipTarget.name}</td></tr>
 <tr><td className={startAlign}>{t("phone")}</td><td className={endAlign} dir="ltr">{([paySlipTarget.phone, paySlipTarget.phone2].filter(Boolean).join(" / ") || "—")}</td></tr>
 {paySlipTarget.location && <tr><td className={startAlign}>{t("location") || "Location"}</td><td className={endAlign}>{displayText(paySlipTarget.location)}</td></tr>}
 <tr><td className={startAlign}>{t("date")}</td><td className={endAlign} dir="ltr">{entry.date || new Date().toLocaleDateString("en-PK")}</td></tr>
 </tbody></table>
 <div className="border-t-2 border-black" />
 <table className="w-full text-[13px] font-bold leading-tight my-1"><tbody>
 <tr><td className={startAlign}>Previous Remaining</td><td className={endAlign} dir="ltr">PKR {money(entry.previousLoan)}</td></tr>
 <tr><td className={startAlign}>Amount Paid</td><td className={endAlign} dir="ltr">- PKR {money(entry.paid)}</td></tr>
 <tr className="text-[15px]"><td className={startAlign}>{t("remainingAmount")}</td><td className={endAlign} dir="ltr">PKR {money(entry.newLoan)}</td></tr>
 </tbody></table>
 <div className="border-t-2 border-black mt-2 pt-1.5 text-center"><p className="text-[13px] font-bold text-black">{printerSettings.footer || t("thankYou")}</p></div>
 </div>
 </PrintArea>
 );
 })()}

 {/* ── Edit Loan Entry Modal (corrects a past loan amount, keeps audit) ── */}
 {editEntryTarget && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6">
 <div className="flex items-center justify-between mb-1">
 <h2 className="text-xl font-extrabold text-gray-900">{t("editLoanAmount") || "Edit Loan Amount"}</h2>
 <button onClick={() => setEditEntryTarget(null)} className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={18} /></button>
 </div>
 <p className="text-sm text-gray-400 mb-4">{selected?.name} · {displayText(editEntryTarget.date)}</p>
 <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 mb-4 flex items-start gap-2">
 <AlertTriangle size={15} className="text-amber-600 flex-shrink-0 mt-0.5" />
 <p className="text-xs text-amber-800">{t("editLoanAuditNote") || "The original amount, who changed it and when are saved permanently for security."}</p>
 </div>
 {error && <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3 py-2.5 mb-4">{error}</div>}
 <div className="space-y-4">
 <div className="bg-gray-50 rounded-xl px-4 py-3 flex justify-between text-sm">
 <span className="text-gray-500">{t("currentAmount") || "Current amount"}</span>
 <span className="font-extrabold text-gray-800" dir="ltr">PKR {money(editEntryTarget.amountAdded ?? editEntryTarget.total)}</span>
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("correctedAmount") || "Corrected Amount"} *</label>
 <input type="number" min="0" value={editEntryForm.amount}
 onChange={(e) => setEditEntryForm({ ...editEntryForm, amount: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none text-sm" />
 </div>
 {Number(editEntryForm.amount) >= 0 && editEntryForm.amount !== "" && selected && (
 <div className="bg-gray-50 rounded-xl p-3 text-sm flex justify-between">
 <span className="text-gray-500">{t("newRemainingBalance") || "New remaining balance"}</span>
 <span className="font-extrabold text-red-600" dir="ltr">PKR {money(Math.max(0, Number(selected.remainingLoan || 0) - Number(editEntryTarget.amountAdded ?? editEntryTarget.total ?? 0) + Number(editEntryForm.amount || 0)))}</span>
 </div>
 )}
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("reason") || "Reason"}</label>
 <input value={editEntryForm.reason} onChange={(e) => setEditEntryForm({ ...editEntryForm, reason: e.target.value })}
 placeholder={t("reasonPlaceholder") || "e.g. entered 2000 instead of 1500"}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none text-sm" />
 </div>
 </div>
 <div className="flex gap-3 mt-6">
 <button onClick={() => setEditEntryTarget(null)} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">{t("cancel")}</button>
 <button onClick={handleEditEntry} disabled={saving}
 className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-300 text-white rounded-xl font-bold transition-colors">
 {saving ? "Saving…" : (t("saveCorrection") || "Save Correction")}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* ── Edit Payment Modal ──
 Money already moved when this payment was recorded, so the form shows
 exactly what the correction does to the balance and the till/bank
 before it can be saved, and won't save without a reason. */}
 {payEditTarget && selected && (() => {
 // Same rules and arithmetic the save runs (utils/loanCorrections.js), so the
 // preview can't promise something the save then refuses or does differently.
 const oldAmount = Number(payEditTarget.paid || 0);
 const oldMethod = payEditTarget.paymentMethod || "cash";
 const newAmount = Number(payEditForm.amount);
 const balance = Number(selected.remainingLoan || 0);
 const changed = newAmount !== oldAmount || payEditForm.method !== oldMethod;
 const problem = paymentAmountProblem(payEditTarget, balance, payEditForm.amount);
 const newBalance = balance + paymentLoanEffect(payEditTarget) - newAmount;
 const { cash: cashDelta, bank: bankDelta } = repaymentMoneyDelta(
 { amount: oldAmount, method: oldMethod },
 { amount: newAmount, method: payEditForm.method }
 );
 const canSave = !problem && changed && payEditForm.reason.trim() !== "" && !saving;
 const methods = PAYMENT_METHODS.includes(oldMethod) ? PAYMENT_METHODS : [oldMethod, ...PAYMENT_METHODS];
 const signed = (value) => `${value > 0 ? "+" : "−"} PKR ${money(Math.abs(value))}`;
 return (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6 max-h-[92vh] overflow-y-auto">
 <div className="flex items-center justify-between mb-1">
 <h2 className="text-xl font-extrabold text-gray-900">{tr("editPayment", "Edit payment")}</h2>
 <button onClick={() => setPayEditTarget(null)} className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={18} /></button>
 </div>
 <p className="text-sm text-gray-400 mb-4">{selected.name} · {displayText(payEditTarget.date)}</p>
 <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4 flex items-start gap-2">
 <AlertTriangle size={15} className="text-amber-600 flex-shrink-0 mt-0.5" />
 <p className="text-xs text-amber-800">{tr("paymentEditWarning", "This changes the customer's balance and your cash/bank totals. The original amount, who changed it and when are saved permanently.")}</p>
 </div>
 {error && <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3 py-2.5 mb-4">{error}</div>}
 <div className="space-y-4">
 <div className="bg-gray-50 rounded-xl px-4 py-3 flex justify-between text-sm">
 <span className="text-gray-500">{tr("recordedPayment", "Recorded payment")}</span>
 <span className="font-extrabold text-gray-800" dir="ltr">PKR {money(oldAmount)} <span className="font-semibold text-gray-500 capitalize">· {oldMethod}</span></span>
 </div>
 <div className="grid grid-cols-2 gap-3">
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{tr("correctedAmount", "Corrected Amount")} *</label>
 <input type="number" min="0" value={payEditForm.amount}
 onChange={(e) => setPayEditForm({ ...payEditForm, amount: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none text-sm" />
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("paymentMethod")}</label>
 <select value={payEditForm.method} onChange={(e) => setPayEditForm({ ...payEditForm, method: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none text-sm capitalize">
 {methods.map((m) => <option key={m} value={m}>{PAYMENT_METHODS.includes(m) ? t(m) : m}</option>)}
 </select>
 </div>
 </div>
 {problem && payEditForm.amount !== "" && (
 <p className="text-xs font-semibold text-red-600">{problem}</p>
 )}
 {!problem && changed && (
 <div className="bg-gray-50 rounded-xl p-3 text-sm space-y-1.5">
 <div className="flex justify-between gap-3">
 <span className="text-gray-500">{tr("customerBalance", "Customer balance")}</span>
 <span className="font-extrabold text-red-600" dir="ltr">PKR {money(balance)} → PKR {money(newBalance)}</span>
 </div>
 {cashDelta !== 0 && (
 <div className="flex justify-between gap-3">
 <span className="text-gray-500">{tr("cashInHand", "Cash in hand")}</span>
 <span className="font-bold text-gray-800" dir="ltr">{signed(cashDelta)}</span>
 </div>
 )}
 {bankDelta !== 0 && (
 <div className="flex justify-between gap-3">
 <span className="text-gray-500">{t("bank")}</span>
 <span className="font-bold text-gray-800" dir="ltr">{signed(bankDelta)}</span>
 </div>
 )}
 </div>
 )}
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{tr("reason", "Reason")} *</label>
 <input value={payEditForm.reason} onChange={(e) => setPayEditForm({ ...payEditForm, reason: e.target.value })}
 placeholder={tr("paymentReasonPlaceholder", "e.g. customer paid 1500, entered 2000")}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none text-sm" />
 </div>
 </div>
 <div className="flex gap-3 mt-6">
 <button onClick={() => setPayEditTarget(null)} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">{t("cancel")}</button>
 <button onClick={handlePayEdit} disabled={!canSave}
 className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-300 text-white rounded-xl font-bold transition-colors">
 {saving ? "Saving…" : tr("saveCorrection", "Save Correction")}
 </button>
 </div>
 </div>
 </div>
 );
 })()}

 {/* ── Delete Entry Modal (payment or loan) ──
 The heaviest step on this screen. Deleting a payment puts the debt back
 and takes the money out of the till/bank; deleting a loan takes it off
 the balance. Needs a reason AND the confirm word typed out, so it can't
 happen from a stray tap. */}
 {deleteEntryTarget && selected && (() => {
 const isPaymentEntry = deleteEntryTarget.type === "Payment";
 const amount = isPaymentEntry ? Number(deleteEntryTarget.paid || 0) : loanEntryAmount(deleteEntryTarget);
 const balance = Number(selected.remainingLoan || 0);
 const newBalance = isPaymentEntry
 ? balance + paymentLoanEffect(deleteEntryTarget)
 : balance - amount;
 // Same rule the save enforces (utils/loanCorrections.js).
 const problem = isPaymentEntry ? "" : loanEntryDeleteProblem(deleteEntryTarget, balance);
 const online = isOnlineTender(deleteEntryTarget.paymentMethod);
 const confirmed = deleteEntryForm.confirm.trim().toUpperCase() === DELETE_CONFIRM_WORD;
 const canDelete = !problem && confirmed && deleteEntryForm.reason.trim() !== "" && !saving;
 const title = isPaymentEntry ? tr("deletePayment", "Delete payment") : tr("deleteLoan", "Delete loan");
 return (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6 max-h-[92vh] overflow-y-auto">
 <div className="flex flex-col items-center text-center mb-4">
 <div className="w-14 h-14 bg-red-50 rounded-2xl flex items-center justify-center mb-3">
 <AlertTriangle size={28} className="text-red-500" />
 </div>
 <h2 className="text-xl font-extrabold text-gray-900 mb-1">{title}</h2>
 <p className="text-gray-500 text-sm">
 {isPaymentEntry
 ? tr("paymentDeleteWarning", "Only delete a payment that never really happened (e.g. entered twice). The amount goes back onto the customer's loan and is taken out of cash/bank. The deletion is recorded permanently.")
 : tr("loanDeleteWarning", "Only delete a loan that was entered by mistake (e.g. entered twice or for the wrong customer). The amount comes off the customer's balance. The deletion is recorded permanently.")}
 </p>
 </div>
 <div className="bg-gray-50 rounded-xl p-4 mb-3 space-y-2 text-sm">
 <div className="flex justify-between gap-3"><span className="text-gray-500">{t("customerName")}</span><span className="font-semibold text-end">{selected.name}</span></div>
 <div className="flex justify-between gap-3"><span className="text-gray-500">{t("date")}</span><span className="font-semibold" dir="ltr">{displayText(deleteEntryTarget.date)}</span></div>
 {isPaymentEntry ? (
 <div className="flex justify-between gap-3"><span className="text-gray-500">{t("paidAmount")}</span><span className="font-extrabold text-emerald-600" dir="ltr">PKR {money(amount)} <span className="font-semibold text-gray-500 capitalize">· {deleteEntryTarget.paymentMethod || "cash"}</span></span></div>
 ) : (
 <div className="flex justify-between gap-3"><span className="text-gray-500">{t("loanAmount")}</span><span className="font-extrabold text-red-600" dir="ltr">PKR {money(amount)}</span></div>
 )}
 {deleteEntryTarget.notes && <div className="flex justify-between gap-3"><span className="text-gray-500">{t("notes")}</span><span className="font-semibold text-end">{deleteEntryTarget.notes}</span></div>}
 </div>
 {problem ? (
 <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4 text-xs font-semibold text-red-700">{problem}</div>
 ) : (
 <div className="bg-red-50 border border-red-100 rounded-xl p-4 mb-4 space-y-2 text-sm">
 <div className="flex justify-between gap-3"><span className="text-gray-600">{tr("customerBalance", "Customer balance")}</span><span className="font-extrabold text-red-600" dir="ltr">PKR {money(balance)} → PKR {money(newBalance)}</span></div>
 {isPaymentEntry && (
 <div className="flex justify-between gap-3"><span className="text-gray-600">{online ? t("bank") : tr("cashInHand", "Cash in hand")}</span><span className="font-bold text-gray-800" dir="ltr">− PKR {money(amount)}</span></div>
 )}
 </div>
 )}
 {error && <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3 py-2.5 mb-4">{error}</div>}
 {!problem && (
 <div className="space-y-4">
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{tr("reason", "Reason")} *</label>
 <input value={deleteEntryForm.reason} onChange={(e) => setDeleteEntryForm({ ...deleteEntryForm, reason: e.target.value })}
 placeholder={isPaymentEntry ? tr("deleteReasonPlaceholder", "e.g. same payment entered twice") : tr("deleteLoanReasonPlaceholder", "e.g. loan entered twice")}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-red-500 focus:outline-none text-sm" />
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">
 {tr("typeToConfirm", "Type the word below to confirm")}: <span className="font-mono text-red-600" dir="ltr">{DELETE_CONFIRM_WORD}</span>
 </label>
 <input value={deleteEntryForm.confirm} onChange={(e) => setDeleteEntryForm({ ...deleteEntryForm, confirm: e.target.value })}
 placeholder={DELETE_CONFIRM_WORD} dir="ltr" autoComplete="off" autoCapitalize="characters"
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-red-500 focus:outline-none text-sm font-mono tracking-widest" />
 </div>
 </div>
 )}
 <div className="flex gap-3 mt-6">
 <button onClick={() => setDeleteEntryTarget(null)} className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition">{t("cancel")}</button>
 <button onClick={handleDeleteEntry} disabled={!canDelete}
 className="flex-1 py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 disabled:bg-gray-300 transition">
 {saving ? "Deleting…" : title}
 </button>
 </div>
 </div>
 </div>
 );
 })()}

 {/* ── Borrow From Customer Modal (F5) ── */}
 {showBorrow && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6">
 <div className="flex items-center justify-between mb-4">
 <h2 className="text-xl font-extrabold text-gray-900">{t("borrowFromCustomer")}</h2>
 <button onClick={() => setShowBorrow(false)} className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={18} /></button>
 </div>
 {error && <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3 py-2.5 mb-4">{error}</div>}
 <div className="space-y-4">
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("customerName")} *</label>
 <select value={borrowForm.customerId} onChange={(e) => setBorrowForm({ ...borrowForm, customerId: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-purple-500 focus:outline-none text-sm">
 <option value="">Select customer…</option>
 {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.id})</option>)}
 </select>
 </div>
 {borrowCustomer && (
 <div className="bg-purple-50 border border-purple-100 rounded-xl px-4 py-3 flex justify-between items-center">
 <span className="text-sm text-gray-600">{t("borrowedBalance")}</span>
 <span className="font-extrabold text-purple-600">PKR {money(borrowCustomer.borrowedBalance)}</span>
 </div>
 )}
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("borrowedAmount")} *</label>
 <input type="number" min="0" value={borrowForm.amount}
 onChange={(e) => setBorrowForm({ ...borrowForm, amount: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-purple-500 focus:outline-none text-sm" />
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Date</label>
 <input type="date" value={borrowForm.date} onChange={(e) => setBorrowForm({ ...borrowForm, date: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-purple-500 focus:outline-none text-sm" />
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{t("notes")}</label>
 <input value={borrowForm.notes} onChange={(e) => setBorrowForm({ ...borrowForm, notes: e.target.value })}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-purple-500 focus:outline-none text-sm" />
 </div>
 </div>
 <div className="flex gap-3 mt-6">
 <button onClick={() => setShowBorrow(false)} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">{t("cancel")}</button>
 <button onClick={handleBorrowSave} disabled={saving}
 className="flex-1 py-3 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 text-white rounded-xl font-bold transition-colors">
 {saving ? "Saving…" : t("recordBorrow")}
 </button>
 </div>
 </div>
 </div>
 )}

 {billReceiptTarget && <CustomerBillReceipt {...billReceiptTarget} storeInfo={storeInfo} printerSettings={printerSettings} t={t} isRTL={isRTL} onClose={() => setBillReceiptTarget(null)} />}

 {/* One sheet for every slip on this screen — the target carries the node id
 and the caption, so nothing here needs to know which slip it is. */}
 {shareTarget && (
 <>
 {shareTarget.statementSnapshot && <PrintArea id="loan-share-print-area" isRTL={shareTarget.statementSnapshot.isRTL}>
 <LoanStatementBody {...shareTarget.statementSnapshot} t={t} />
 </PrintArea>}
 <ShareSheet
 elementId={shareTarget.elementId}
 title={shareTarget.title}
 subtitle={shareTarget.subtitle}
 filenameBase={shareTarget.filenameBase}
 shareTitle={shareTarget.shareTitle}
 message={shareTarget.message}
 phone={shareTarget.phone}
 phone2={shareTarget.phone2}
 onClose={() => setShareTarget(null)}
 t={t}
 />
 </>
 )}
 </div>
 );
}

export { Loans };
