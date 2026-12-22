/**
 * BorrowedLoans.jsx
 * Admin-only module for loans the store has taken from external lenders.
 * Mirrors the visual language of Loans.jsx but uses a distinct rose/orange
 * palette to signal "money we OWE" vs. "money owed TO us".
 */

import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
 AlertTriangle, ArrowDownLeft, ArrowUpRight, BadgeCheck,
 CalendarClock, ChevronDown, ChevronUp, Clock, CreditCard,
 FileText, Pencil, Plus, RefreshCw, Search, Trash2, TrendingDown,
 TrendingUp, X, Wallet,
} from "lucide-react";
import {
 fetchBorrowedLoans,
 addBorrowedLoan,
 updateBorrowedLoan,
 deleteBorrowedLoan,
 addRepayment,
 fetchRepayments,
 addBorrowing,
 fetchBorrowings,
 editBorrowedLoanAmount,
 editBorrowing,
 computeBorrowedLoanStats,
} from "../../services/borrowedLoanService"; // adjust path as needed
import { useApp } from "../../context/AppContext.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { printThermal } from "../../services/receiptService.js";
import { ShareSheet, PrintArea } from "../common/ShareSheet.jsx";
import { makeTr } from "../../utils/tr.js";
import { Printer, Share2 } from "lucide-react";

/* ─── Helpers ───────────────────────────────────────────────────── */
function money(v) { return Number(v || 0).toLocaleString(); }
function pct(paid, total) {
 if (!total) return 0;
 return Math.min(100, Math.round((paid / total) * 100));
}

// Reshape a customer with a borrowedBalance (money the store owes them —
// overpayments kept as credit, or a manual "Record Borrowing" from
// Loans.jsx) into the same row shape as a borrowedLoans doc, so it can sit
// in the same table/stats/view-modal as external lenders without a second
// set of components. `borrowHistory` mixes "Borrow" (+) and "Bill
// Deduction" (-) entries — split them the way the lender flow splits
// borrowings vs repayments so the existing detail view keeps working as-is.
function customerToBorrowRow(customer) {
 const history = Array.isArray(customer.borrowHistory) ? customer.borrowHistory : [];
 const totalBorrowed = history.reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0);
 const totalRepaid = history.reduce((sum, e) => sum + Math.max(0, -Number(e.amount || 0)), 0);
 // History is stored newest-first, so the oldest entry is the last item.
 const dateTaken = history.length ? history[history.length - 1].date || "" : "";
 const remainingAmount = Math.max(0, Number(customer.borrowedBalance || 0));
 return {
 id: `CUST:${customer.id}`,
 source: "customer",
 customerId: customer.id,
 lenderName: customer.name,
 phone: customer.phone || "",
 phone2: customer.phone2 || "",
 cnic: "",
 amount: totalBorrowed,
 paidAmount: totalRepaid,
 remainingAmount,
 dateTaken,
 dueDate: "",
 interestRate: 0,
 notes: "",
 status: remainingAmount <= 0 ? "paid" : "active",
 borrowHistory: history,
 };
}

const STATUS_CONFIG = {
 active: { label: "Active", bg: "bg-sky-100", text: "text-sky-700", dot: "bg-sky-500", icon: Clock },
 paid: { label: "Paid", bg: "bg-emerald-100", text: "text-emerald-700", dot: "bg-emerald-500", icon: BadgeCheck },
 overdue: { label: "Overdue", bg: "bg-red-100", text: "text-red-700", dot: "bg-red-500", icon: AlertTriangle },
};

function StatusBadge({ status }) {
 const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.active;
 const Icon = cfg.icon;
 return (
 <span className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${cfg.bg} ${cfg.text}`}>
 <Icon size={11} />
 {cfg.label}
 </span>
 );
}

function ProgressBar({ paid, total }) {
 const p = pct(paid, total);
 return (
 <div className="w-full bg-gray-100 rounded-full h-1.5 mt-1">
 <div
 className={`h-1.5 rounded-full transition-all ${p >= 100 ? "bg-emerald-500" : p > 60 ? "bg-amber-500" : "bg-rose-500"}`}
 style={{ width: `${p}%` }}
 />
 </div>
 );
}

const emptyLoan = {
 lenderName: "", phone: "", phone2: "", cnic: "", amount: "",
 dateTaken: new Date().toISOString().split("T")[0],
 dueDate: "", interestRate: "", notes: "",
};
const emptyRepayment = { amount: "", date: new Date().toISOString().split("T")[0], note: "" };

/* ─── Main Component ────────────────────────────────────────────── */
export function BorrowedLoans() {
 const { t, storeInfo, customers } = useApp();
 const tr = makeTr(t);
 const { profile } = useAuth();
 const navigate = useNavigate();
 const actorName = profile?.name || profile?.email || "System";
 const [loans, setLoans] = useState([]);
 const [loading, setLoading] = useState(true);
 const [searchQuery, setSearchQuery] = useState("");
 const [statusFilter, setStatusFilter] = useState("all");

 // Modals
 const [showAddEdit, setShowAddEdit] = useState(false);
 const [editingLoan, setEditingLoan] = useState(null);
 const [form, setForm] = useState(emptyLoan);

 const [viewLoan, setViewLoan] = useState(null);
 const [viewRepayments, setViewRepayments] = useState([]);
 const [loadingRepayments, setLoadingRepayments] = useState(false);
 const [expandedLoanId, setExpandedLoanId] = useState(null);

 const [showRepayModal, setShowRepayModal] = useState(null); // loan object
 const [repayForm, setRepayForm] = useState(emptyRepayment);

 const [showBorrowMore, setShowBorrowMore] = useState(null); // loan object
 const [borrowMoreForm, setBorrowMoreForm] = useState(emptyRepayment);
 const [viewBorrowings, setViewBorrowings] = useState([]);
 // The borrowed-loan statement is the one thing on this screen a lender asks
 // to be sent a copy of, so it gets the same share sheet as a sales bill.
 const [sharingBorrow, setSharingBorrow] = useState(false);

 // Amount correction (audited): { kind: "principal" | "borrowing", loan, borrowing? }
 const [editTarget, setEditTarget] = useState(null);
 const [editForm, setEditForm] = useState({ amount: "", reason: "" });

 const [deleteTarget, setDeleteTarget] = useState(null);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState(null);
 const [toast, setToast] = useState(null);

 /* ── Data ── */
 const load = async () => {
 setLoading(true);
 try {
 const data = await fetchBorrowedLoans();
 setLoans(data);
 } catch (e) {
 setError(e.message);
 } finally {
 setLoading(false);
 }
 };

 useEffect(() => { load(); }, []);

 const showToast = (msg, type = "success") => {
 setToast({ msg, type });
 setTimeout(() => setToast(null), 3000);
 };

 /* ── Customers with a borrowed balance (money the store owes them) ── */
 const customerRows = useMemo(
 () =>
 customers
 .filter((c) => Number(c.borrowedBalance) > 0 || (Array.isArray(c.borrowHistory) && c.borrowHistory.length > 0))
 .map(customerToBorrowRow),
 [customers]
 );

 // Lender records + customer credit, in one list so the table, stats and
 // search all treat "money we owe" as one pool regardless of where it came from.
 const allRows = useMemo(
 () => [...loans.map((l) => ({ ...l, source: "lender" })), ...customerRows],
 [loans, customerRows]
 );

 /* ── Stats ── */
 const stats = useMemo(() => computeBorrowedLoanStats(allRows), [allRows]);

 /* ── Filter / Search ── */
 const filtered = useMemo(() => {
 const q = searchQuery.toLowerCase();
 return allRows.filter((l) => {
 const matchesQuery =
 !q ||
 l.lenderName.toLowerCase().includes(q) ||
 (l.phone || "").includes(q) ||
 (l.phone2 || "").includes(q) ||
 (l.cnic || "").includes(q) ||
 (l.notes || "").toLowerCase().includes(q);
 const matchesStatus = statusFilter === "all" || l.status === statusFilter;
 return matchesQuery && matchesStatus;
 });
 }, [allRows, searchQuery, statusFilter]);

 const pager = usePagination(filtered, 10);
 const borrowingsPager = usePagination(viewBorrowings, 8);
 const repaymentsPager = usePagination(viewRepayments, 8);

 /* ── Add / Edit ── */
 const openAdd = () => {
 setEditingLoan(null);
 setForm(emptyLoan);
 setError(null);
 setShowAddEdit(true);
 };

 const openEdit = (loan) => {
 setEditingLoan(loan);
 setForm({
 lenderName: loan.lenderName,
 phone: loan.phone || "",
 phone2: loan.phone2 || "",
 cnic: loan.cnic || "",
 amount: String(loan.amount),
 dateTaken: loan.dateTaken || "",
 dueDate: loan.dueDate || "",
 interestRate: loan.interestRate ? String(loan.interestRate) : "",
 notes: loan.notes || "",
 });
 setError(null);
 setShowAddEdit(true);
 };

 const handleSaveLoan = async () => {
 if (!form.lenderName.trim()) { setError("Lender name is required."); return; }
 if (!form.amount || Number(form.amount) <= 0) { setError("Loan amount must be greater than 0."); return; }
 setSaving(true);
 setError(null);
 try {
 if (editingLoan) {
 await updateBorrowedLoan(editingLoan.id, {
 lenderName: form.lenderName.trim(),
 phone: form.phone.trim(),
 phone2: form.phone2.trim(),
 cnic: form.cnic.trim(),
 dueDate: form.dueDate,
 interestRate: Number(form.interestRate || 0),
 notes: form.notes.trim(),
 });
 showToast("Loan updated.");
 } else {
 await addBorrowedLoan(form);
 showToast("Loan added.");
 }
 setShowAddEdit(false);
 await load();
 } catch (e) {
 setError(e.message);
 } finally {
 setSaving(false);
 }
 };

 /* ── Delete ── */
 const handleDelete = async () => {
 if (!deleteTarget) return;
 setSaving(true);
 try {
 await deleteBorrowedLoan(deleteTarget.id, profile?.name || profile?.email || "System");
 setDeleteTarget(null);
 showToast("Loan deleted — recoverable for 60 days.");
 await load();
 } catch (e) {
 setError(e.message);
 } finally {
 setSaving(false);
 }
 };

 /* ── View / Repayments ── */
 const openView = async (loan) => {
 setViewLoan(loan);
 // Customer credit has no repayments/borrowings sub-collections — it's all
 // in the one borrowHistory array — so split it the same way here that
 // customerToBorrowRow split it for the summary numbers, and skip the fetch.
 if (loan.source === "customer") {
 const history = Array.isArray(loan.borrowHistory) ? loan.borrowHistory : [];
 setViewBorrowings(history.filter((e) => Number(e.amount || 0) >= 0));
 setViewRepayments(
 history
 .filter((e) => Number(e.amount || 0) < 0)
 .map((e) => ({ ...e, amount: Math.abs(Number(e.amount || 0)) }))
 );
 setLoadingRepayments(false);
 return;
 }
 setLoadingRepayments(true);
 try {
 const [reps, bors] = await Promise.all([fetchRepayments(loan.id), fetchBorrowings(loan.id)]);
 setViewRepayments(reps);
 setViewBorrowings(bors);
 } catch {
 setViewRepayments([]);
 setViewBorrowings([]);
 } finally {
 setLoadingRepayments(false);
 }
 };

 /* ── Repay ── */
 const openRepay = (loan) => {
 setShowRepayModal(loan);
 setRepayForm(emptyRepayment);
 setError(null);
 };

 const handleRepay = async () => {
 if (!repayForm.amount || Number(repayForm.amount) <= 0) {
 setError("Enter a valid repayment amount.");
 return;
 }
 if (Number(repayForm.amount) > Number(showRepayModal.remainingAmount)) {
 setError("Repayment exceeds remaining balance.");
 return;
 }
 setSaving(true);
 setError(null);
 try {
 await addRepayment(showRepayModal.id, repayForm);
 setShowRepayModal(null);
 showToast("Repayment recorded.");
 await load();
 if (viewLoan?.id === showRepayModal.id) {
 const reps = await fetchRepayments(showRepayModal.id);
 setViewRepayments(reps);
 }
 } catch (e) {
 setError(e.message);
 } finally {
 setSaving(false);
 }
 };

 /* ── Borrow More (top up an existing lender) ── */
 const openBorrowMore = (loan) => {
 setShowBorrowMore(loan);
 setBorrowMoreForm({ amount: "", date: new Date().toISOString().split("T")[0], note: "" });
 setError(null);
 };

 const handleBorrowMore = async () => {
 if (!borrowMoreForm.amount || Number(borrowMoreForm.amount) <= 0) {
 setError("Enter a valid borrow amount.");
 return;
 }
 setSaving(true);
 setError(null);
 try {
 await addBorrowing(showBorrowMore.id, borrowMoreForm);
 setShowBorrowMore(null);
 showToast("Borrowing recorded.");
 await load();
 if (viewLoan?.id === showBorrowMore.id) {
 const [reps, bors] = await Promise.all([fetchRepayments(showBorrowMore.id), fetchBorrowings(showBorrowMore.id)]);
 setViewRepayments(reps);
 setViewBorrowings(bors);
 }
 } catch (e) {
 setError(e.message);
 } finally {
 setSaving(false);
 }
 };

 /* ── Edit amount (audited correction) ── */
 const openEditPrincipal = (loan) => {
 setEditTarget({ kind: "principal", loan });
 setEditForm({ amount: String(loan.amount ?? ""), reason: "" });
 setError(null);
 };
 const openEditBorrowing = (loan, borrowing) => {
 setEditTarget({ kind: "borrowing", loan, borrowing });
 setEditForm({ amount: String(borrowing.amount ?? ""), reason: "" });
 setError(null);
 };

 const handleEditAmount = async () => {
 if (!editTarget) return;
 if (!editForm.amount || Number(editForm.amount) <= 0) { setError("Enter a valid amount."); return; }
 setSaving(true);
 setError(null);
 try {
 const { kind, loan, borrowing } = editTarget;
 if (kind === "principal") {
 await editBorrowedLoanAmount(loan.id, { amount: editForm.amount, reason: editForm.reason, by: actorName });
 } else {
 await editBorrowing(loan.id, borrowing.id, { amount: editForm.amount, reason: editForm.reason, by: actorName });
 }
 setEditTarget(null);
 showToast("Amount corrected — change recorded.");
 await load();
 if (viewLoan?.id === loan.id) {
 const [fresh, bors] = await Promise.all([fetchBorrowedLoans(), fetchBorrowings(loan.id)]);
 setViewLoan(fresh.find((l) => l.id === loan.id) || viewLoan);
 setViewBorrowings(bors);
 }
 } catch (e) {
 setError(e.message);
 } finally {
 setSaving(false);
 }
 };

 /* ─── Render ─────────────────────────────────────────────────── */
 return (
 <div className="space-y-5 font-sans">

 {/* Toast */}
 {toast && (
 <div className={`fixed top-5 right-5 z-[100] flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-xl text-sm font-semibold text-white transition-all
 ${toast.type === "success" ? "bg-emerald-600" : "bg-red-600"}`}>
 {toast.type === "success" ? <BadgeCheck size={16} /> : <AlertTriangle size={16} />}
 {toast.msg}
 </div>
 )}

 {/* ── Page header ── */}
 <div className="flex items-start justify-between flex-wrap gap-3">
 <div>
 <div className="flex items-center gap-2 mb-0.5">
 <div className="w-8 h-8 bg-rose-100 rounded-xl flex items-center justify-center">
 <ArrowDownLeft size={16} className="text-rose-600" />
 </div>
 <h1 className="text-xl sm:text-2xl font-extrabold text-gray-900">{t("borrowedLoans")}</h1>
 </div>
 <p className="text-sm text-gray-400 ml-10">Money the store owes — to lenders, and to customers who overpaid or are owed a refund</p>
 </div>
 <button
 onClick={openAdd}
 className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white px-4 py-2.5 rounded-xl font-bold text-sm shadow-md shadow-rose-200 transition-all"
 >
 <Plus size={16} /> Add Borrowed Loan
 </button>
 </div>

 {/* ── Stats cards ── */}
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
 {[
 { label: "Total Borrowed", value: `PKR ${money(stats.totalLoaned)}`, color: "text-rose-700", bg: "bg-", border: "border-rose-100", icon: ArrowDownLeft },
 { label: "Total Repaid", value: `PKR ${money(stats.totalPaid)}`, color: "text-emerald-700", bg: "bg-emerald-50", border: "border-emerald-100", icon: ArrowUpRight },
 { label: "Still Owed", value: `PKR ${money(stats.totalRemaining)}`, color: "text-amber-700", bg: "bg-amber-50", border: "border-amber-100", icon: Wallet },
 { label: "Overdue Loans", value: stats.overdueCount, color: "text-red-700", bg: "bg-red-50", border: "border-red-100", icon: CalendarClock },
 ].map(({ label, value, color, bg, border, icon: Icon }) => (
 <div key={label} className={`${bg} border ${border} rounded-2xl p-4 flex items-start gap-3`}>
 <div className={`w-9 h-9 rounded-xl ${bg} border ${border} flex items-center justify-center flex-shrink-0 shadow-sm`}>
 <Icon size={18} className={color} />
 </div>
 <div>
 <p className={`text-xl font-extrabold ${color}`}>{value}</p>
 <p className="text-xs text-gray-500 font-medium mt-0.5">{label}</p>
 </div>
 </div>
 ))}
 </div>

 {/* ── Filters ── */}
 <div className="flex flex-col sm:flex-row gap-2">
 <div className="relative flex-1">
 <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
 <input
 type="text"
 value={searchQuery}
 onChange={(e) => setSearchQuery(e.target.value)}
 placeholder="Search by name, phone, CNIC or notes…"
 className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:border-rose-400 focus:ring-2 focus:ring-rose-100 focus:outline-none bg-white shadow-sm"
 />
 </div>
 <div className="flex gap-2 flex-shrink-0">
 {["all", "active", "overdue", "paid"].map((s) => (
 <button
 key={s}
 onClick={() => setStatusFilter(s)}
 className={`px-3.5 py-2.5 rounded-xl text-xs font-bold capitalize transition-all ${
 statusFilter === s
 ? "bg-emerald-600 text-white shadow-sm shadow-rose-200"
 : "bg-white border border-gray-200 text-gray-600 hover:border-gray-300"
 }`}
 >
 {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
 </button>
 ))}
 </div>
 </div>

 {/* ── Table ── */}
 <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
 <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
 <h2 className="font-bold text-gray-700 text-sm flex items-center gap-2">
 <TrendingDown size={15} className="text-rose-500" />
 Loan Records
 </h2>
 <span className="text-xs bg-rose-50 text-rose-700 border border-rose-100 px-2.5 py-1 rounded-full font-bold">
 {filtered.length} records
 </span>
 </div>

 {loading ? (
 <div className="flex items-center justify-center py-20 gap-2 text-gray-400">
 <RefreshCw size={18} className="animate-spin" /> Loading…
 </div>
 ) : filtered.length === 0 ? (
 <div className="flex flex-col items-center justify-center py-20 text-center">
 <div className="w-14 h-14 bg-gray-50 rounded-2xl flex items-center justify-center mb-3">
 <FileText size={24} className="text-gray-200" />
 </div>
 <p className="font-semibold text-gray-400">No borrowed loans found</p>
 <p className="text-xs text-gray-300 mt-1">
 {searchQuery ? "Try a different search" : "Add a loan to get started"}
 </p>
 </div>
 ) : (
 <div className="overflow-x-auto">
 <table className="w-full text-sm">
 <thead>
 {/* Column priority: a phone keeps lender, remaining and the actions —
 tapping the row still expands the full detail panel below it. */}
 <tr className="bg-gray-50 border-b border-gray-100 text-xs">
 {[
 ["Lender", ""],
 ["Phone / CNIC", "hidden md:table-cell"],
 ["Amount", "hidden sm:table-cell"],
 ["Repaid", "hidden md:table-cell"],
 ["Remaining", ""],
 ["Due Date", "hidden lg:table-cell"],
 ["Status", "hidden sm:table-cell"],
 ["", ""]
 ].map(([h, cls]) => (
 <th key={h} className={`text-left py-3 px-2 sm:px-4 font-bold text-gray-500 uppercase tracking-wide whitespace-nowrap ${cls}`}>
 {h}
 </th>
 ))}
 </tr>
 </thead>
 <tbody>
 {/* Key belongs on the fragment, not the inner <tr> — React keys the
 outermost node a map returns, and without it a re-ordered list can
 leave the wrong row expanded. */}
 {pager.pageItems.map((loan) => (
 <Fragment key={loan.id}>
 <tr
 className="border-b border-gray-50 hover:bg-rose-50/30 transition-colors cursor-pointer"
 onClick={() => setExpandedLoanId(expandedLoanId === loan.id ? null : loan.id)}
 >
 <td className="py-3.5 px-2 sm:px-4">
 <p className="font-bold text-gray-900 flex items-center gap-1.5 flex-wrap">
 {loan.lenderName}
 {loan.source === "customer" && (
 <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700 uppercase tracking-wide">Customer</span>
 )}
 </p>
 <p className="text-xs text-gray-400 font-mono">{loan.dateTaken}</p>
 {/* Status rides along under the name once its own column is hidden */}
 <div className="sm:hidden mt-1"><StatusBadge status={loan.status} /></div>
 </td>
 <td className="py-3.5 px-4 text-gray-600 hidden md:table-cell">
 <p>{[loan.phone, loan.phone2].filter(Boolean).join(" / ") || "—"}</p>
 {loan.cnic && <p className="text-xs text-gray-400 font-mono">{loan.cnic}</p>}
 </td>
 <td className="py-3.5 px-4 font-bold text-gray-800 hidden sm:table-cell">PKR {money(loan.amount)}</td>
 <td className="py-3.5 px-4 text-emerald-700 font-semibold hidden md:table-cell">PKR {money(loan.paidAmount)}</td>
 <td className="py-3.5 px-2 sm:px-4">
 <p className={`font-extrabold tabular-nums ${loan.remainingAmount > 0 ? "text-rose-600" : "text-emerald-600"}`} dir="ltr">
 PKR {money(loan.remainingAmount)}
 </p>
 <ProgressBar paid={loan.paidAmount} total={loan.amount} />
 <p className="sm:hidden text-[11px] text-gray-400 mt-0.5 tabular-nums" dir="ltr">of PKR {money(loan.amount)}</p>
 </td>
 <td className="py-3.5 px-4 text-gray-500 text-xs font-medium hidden lg:table-cell">{loan.dueDate || "—"}</td>
 <td className="py-3.5 px-4 hidden sm:table-cell"><StatusBadge status={loan.status} /></td>
 <td className="py-3.5 px-2 sm:px-4">
 <div className="flex items-center gap-1 flex-wrap justify-end" onClick={(e) => e.stopPropagation()}>
 <button
 onClick={() => openView(loan)}
 className="p-1.5 text-sky-600 hover:bg-sky-50 rounded-lg transition-colors"
 title="View details"
 >
 <FileText size={15} />
 </button>
 {/* Customer credit is created and repaid through the POS overpayment
 popup, the Customer Loans "Record Borrowing" form, and bill deductions —
 not through the lender-only forms below, which write to the
 borrowedLoans collection this row doesn't belong to. */}
 {loan.source === "customer" ? (
 <button
 onClick={() => navigate("/admin/loans")}
 className="p-1.5 text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
 title="Manage in Customer Loans"
 >
 <ArrowUpRight size={15} />
 </button>
 ) : (
 <>
 <button
 onClick={() => openBorrowMore(loan)}
 className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
 title="Borrow more from this lender"
 >
 <ArrowDownLeft size={15} />
 </button>
 {loan.status !== "paid" && (
 <button
 onClick={() => openRepay(loan)}
 className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
 title="Record repayment"
 >
 <TrendingUp size={15} />
 </button>
 )}
 <button
 onClick={() => openEdit(loan)}
 className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
 title="Edit loan"
 >
 <Pencil size={15} />
 </button>
 <button
 onClick={() => setDeleteTarget(loan)}
 className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
 title="Delete"
 >
 <Trash2 size={15} />
 </button>
 </>
 )}
 <button className="p-1.5 text-gray-400">
 {expandedLoanId === loan.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
 </button>
 </div>
 </td>
 </tr>

{/* Inline expand — notes (interest removed) + meta */}
 {expandedLoanId === loan.id && (
 <tr key={`${loan.id}-exp`} className="bg-rose-50/40 border-b border-rose-100">
 <td colSpan={8} className="px-4 sm:px-6 py-4">
 {/* The columns dropped from narrow layouts reappear here, so nothing
 is unreachable on a phone. */}
 <div className="grid grid-cols-2 gap-3 text-sm mb-4 lg:hidden">
 <div className="md:hidden">
 <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Phone / CNIC</p>
 <p className="font-semibold text-gray-700 break-all">{[loan.phone, loan.phone2].filter(Boolean).join(" / ") || "—"}</p>
 {loan.cnic && <p className="text-xs text-gray-400 font-mono break-all">{loan.cnic}</p>}
 </div>
 <div className="sm:hidden">
 <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Amount</p>
 <p className="font-semibold text-gray-700 tabular-nums" dir="ltr">PKR {money(loan.amount)}</p>
 </div>
 <div className="md:hidden">
 <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Repaid</p>
 <p className="font-semibold text-emerald-700 tabular-nums" dir="ltr">PKR {money(loan.paidAmount)}</p>
 </div>
 <div>
 <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Due Date</p>
 <p className="font-semibold text-gray-700">{loan.dueDate || "—"}</p>
 </div>
 </div>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
 <div>
 <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Date Taken</p>
 <p className="font-semibold text-gray-700">{loan.dateTaken || "—"}</p>
 </div>
 <div>
 <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Notes</p>
 <p className="text-gray-600">{loan.notes || "No notes added."}</p>
 </div>
 </div>
 </td>
 </tr>
 )}
 </Fragment>
 ))}
 </tbody>
 </table>
 <Pagination
 page={pager.page}
 totalPages={pager.totalPages}
 from={pager.from}
 to={pager.to}
 total={pager.total}
 onChange={pager.setPage}
 className="border-t border-gray-100"
 />
 </div>
 )}
 </div>

 {/* ─── Add / Edit Modal ──────────────────────────────────────── */}
 {showAddEdit && (
 <Modal onClose={() => setShowAddEdit(false)} title={editingLoan ? "Edit Loan" : "Add Borrowed Loan"}>
 <div className="space-y-4">
 {error && <ErrorBanner msg={error} />}
 <Field label="Lender Name *">
 <Input value={form.lenderName} onChange={(v) => setForm({ ...form, lenderName: v })} placeholder="Ali Khan / ABC Supplier" />
 </Field>
 <div className="grid grid-cols-2 gap-3">
 <Field label="Phone">
 <Input value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} placeholder="+92…" />
 </Field>
 <Field label={t("phone2")}>
 <Input type="tel" value={form.phone2} onChange={(v) => setForm({ ...form, phone2: v })} placeholder="+92…" />
 </Field>
 <Field label="CNIC (optional)">
 <Input value={form.cnic} onChange={(v) => setForm({ ...form, cnic: v })} placeholder="XXXXX-XXXXXXX-X" />
 </Field>
 </div>
 {!editingLoan && (
 <Field label="Loan Amount (PKR) *">
 <Input type="number" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} placeholder="0" min="0" />
 </Field>
 )}
 <div className="grid grid-cols-2 gap-3">
 {!editingLoan && (
 <Field label="Date Taken">
 <Input type="date" value={form.dateTaken} onChange={(v) => setForm({ ...form, dateTaken: v })} />
 </Field>
 )}
 <Field label="Due Date">
 <Input type="date" value={form.dueDate} onChange={(v) => setForm({ ...form, dueDate: v })} />
 </Field>
 <Field label="Interest Rate (%)">
 <Input type="number" value={form.interestRate} onChange={(v) => setForm({ ...form, interestRate: v })} placeholder="0" min="0" step="0.1" />
 </Field>
 </div>
 <Field label="Notes / Reason">
 <textarea
 value={form.notes}
 onChange={(e) => setForm({ ...form, notes: e.target.value })}
 rows={3}
 placeholder="Why was this loan taken?"
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm resize-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100 focus:outline-none"
 />
 </Field>
 </div>
 <ModalFooter
 onCancel={() => setShowAddEdit(false)}
 onSave={handleSaveLoan}
 saving={saving}
 saveLabel={editingLoan ? "Save Changes" : "Add Loan"}
 color="rose"
 />
 </Modal>
 )}

 {/* ─── Repayment Modal ───────────────────────────────────────── */}
 {showRepayModal && (
 <Modal onClose={() => setShowRepayModal(null)} title="Record Repayment">
 <div className="bg-rose-50 border border-rose-100 rounded-2xl p-4 mb-4">
 <p className="text-sm font-bold text-gray-800">{showRepayModal.lenderName}</p>
 <p className="text-xs text-gray-500 mt-0.5">Remaining: <span className="font-extrabold text-rose-600">PKR {money(showRepayModal.remainingAmount)}</span></p>
 </div>
 {error && <ErrorBanner msg={error} />}
 <div className="space-y-4">
 <Field label="Amount Paid (PKR) *">
 <Input type="number" value={repayForm.amount} onChange={(v) => setRepayForm({ ...repayForm, amount: v })} placeholder="0" min="1" max={showRepayModal.remainingAmount} />
 </Field>
 <Field label="Payment Date">
 <Input type="date" value={repayForm.date} onChange={(v) => setRepayForm({ ...repayForm, date: v })} />
 </Field>
 <Field label="Note (optional)">
 <Input value={repayForm.note} onChange={(v) => setRepayForm({ ...repayForm, note: v })} placeholder="Cash / Bank transfer…" />
 </Field>
 </div>
 <ModalFooter
 onCancel={() => setShowRepayModal(null)}
 onSave={handleRepay}
 saving={saving}
 saveLabel="Record Payment"
 color="emerald"
 />
 </Modal>
 )}

 {/* ─── Borrow More Modal ────────────────────────────────────── */}
 {showBorrowMore && (
 <Modal onClose={() => setShowBorrowMore(null)} title="Borrow More">
 <div className="bg-rose-50 border border-rose-100 rounded-2xl p-4 mb-4">
 <p className="text-sm font-bold text-gray-800">{showBorrowMore.lenderName}</p>
 <p className="text-xs text-gray-500 mt-0.5">
 Current outstanding: <span className="font-extrabold text-rose-600">PKR {money(showBorrowMore.remainingAmount)}</span>
 </p>
 </div>
 {error && <ErrorBanner msg={error} />}
 <div className="space-y-4">
 <Field label="Amount Borrowed (PKR) *">
 <Input type="number" value={borrowMoreForm.amount} onChange={(v) => setBorrowMoreForm({ ...borrowMoreForm, amount: v })} placeholder="0" min="1" />
 </Field>
 <Field label="Date">
 <Input type="date" value={borrowMoreForm.date} onChange={(v) => setBorrowMoreForm({ ...borrowMoreForm, date: v })} />
 </Field>
 <Field label="Note (optional)">
 <Input value={borrowMoreForm.note} onChange={(v) => setBorrowMoreForm({ ...borrowMoreForm, note: v })} placeholder="Reason / source…" />
 </Field>
 {Number(borrowMoreForm.amount) > 0 && (
 <div className="bg-gray-50 rounded-xl p-3 text-sm flex justify-between">
 <span className="text-gray-500">New outstanding</span>
 <span className="font-extrabold text-rose-600">
 PKR {money(Number(showBorrowMore.remainingAmount) + Number(borrowMoreForm.amount || 0))}
 </span>
 </div>
 )}
 </div>
 <ModalFooter
 onCancel={() => setShowBorrowMore(null)}
 onSave={handleBorrowMore}
 saving={saving}
 saveLabel="Record Borrowing"
 color="rose"
 />
 </Modal>
 )}

 {/* ─── View / Detail Modal ──────────────────────────────────── */}
 {viewLoan && (
 <Modal onClose={() => setViewLoan(null)} title={viewLoan.lenderName} wide>
 <div className="space-y-4">
 <div className="flex justify-end gap-2">
 <button onClick={() => printThermal("borrow-print-area")} className="flex items-center gap-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-sm font-bold">
 <Printer size={15} /> {t("print")}
 </button>
 <button onClick={() => setSharingBorrow(true)} className="flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-800 rounded-xl text-sm font-bold">
 <Share2 size={15} /> {tr("share", "Share")}
 </button>
 </div>

 {/* Printable + shareable borrowed statement (80mm thermal). Parked
 off-screen rather than `hidden` so the share path can rasterise it. */}
 <PrintArea id="borrow-print-area">
 <div className="text-center mb-1">
 <p className="text-[19px] font-extrabold text-black">{storeInfo?.name}</p>
 {storeInfo?.address && <p className="text-[12px] font-semibold text-black">{storeInfo.address}</p>}
 {storeInfo?.phone && <p className="text-[12px] font-semibold text-black">{t("tel")}: {storeInfo.phone}</p>}
 </div>
 <div className="border-t-2 border-black" />
 <p className="text-center text-[14px] font-extrabold text-black py-1">{t("borrowStatement") || "Borrowed Statement"}</p>
 <div className="border-t-2 border-black" />
 <table className="w-full text-[13px] font-semibold text-black my-1"><tbody>
 <tr><td className="text-left">{t("lenderName")}</td><td className="text-right font-extrabold">{viewLoan.lenderName}</td></tr>
 <tr><td className="text-left">{t("phone")}</td><td className="text-right">{[viewLoan.phone, viewLoan.phone2].filter(Boolean).join(" / ") || "—"}</td></tr>
 <tr><td className="text-left">{t("date")}</td><td className="text-right" dir="ltr">{new Date().toLocaleDateString("en-PK")}</td></tr>
 </tbody></table>
 <div className="border-t-2 border-black" />
 <table className="w-full text-[13px] font-bold text-black my-1"><tbody>
 <tr><td className="text-left">{t("totalBorrowed") || "Total Borrowed"}</td><td className="text-right" dir="ltr">PKR {money(viewLoan.amount)}</td></tr>
 <tr><td className="text-left">{t("repaid") || "Repaid"}</td><td className="text-right" dir="ltr">PKR {money(viewLoan.paidAmount)}</td></tr>
 <tr className="text-[15px]"><td className="text-left">{t("stillOwed") || "Still Owed"}</td><td className="text-right" dir="ltr">PKR {money(viewLoan.remainingAmount)}</td></tr>
 </tbody></table>
 {viewBorrowings.length > 0 && (
 <>
 <div className="border-t-2 border-black" />
 <p className="text-[12px] font-extrabold uppercase text-black py-1">Borrowings</p>
 <table className="w-full text-[12px] text-black"><tbody>
 {viewBorrowings.map((b) => <tr key={b.id} className="border-b border-gray-400"><td>{b.date}</td><td className="text-right font-bold" dir="ltr">+ {money(b.amount)}</td></tr>)}
 </tbody></table>
 </>
 )}
 {viewRepayments.length > 0 && (
 <>
 <div className="border-t-2 border-black" />
 <p className="text-[12px] font-extrabold uppercase text-black py-1">Repayments</p>
 <table className="w-full text-[12px] text-black"><tbody>
 {viewRepayments.map((r) => <tr key={r.id} className="border-b border-gray-400"><td>{r.date}</td><td className="text-right font-bold" dir="ltr">- {money(r.amount)}</td></tr>)}
 </tbody></table>
 </>
 )}
 <div className="border-t-2 border-black mt-2 pt-1 text-center"><p className="text-[12px] font-bold text-black">{t("thankYou")}</p></div>
 </PrintArea>

 {/* Meta */}
 <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
 {[
 ["Phone", viewLoan.phone || "—"],
 ["CNIC", viewLoan.cnic || "—"],
 ["Date Taken", viewLoan.dateTaken || "—"],
 ["Due Date", viewLoan.dueDate || "—"],
 ["Interest", viewLoan.interestRate ? `${viewLoan.interestRate}%` : "None"],
 ["Status", null],
 ].map(([label, val]) => (
 <div key={label} className="bg-gray-50 rounded-xl p-3">
 <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">{label}</p>
 {label === "Status" ? <StatusBadge status={viewLoan.status} /> : <p className="font-semibold text-gray-800">{val}</p>}
 </div>
 ))}
 </div>

 {/* Amounts */}
 <div className="grid grid-cols-3 gap-3">
 <div className="bg-rose-50 border border-rose-100 rounded-2xl p-3 text-center relative">
 {viewLoan.source !== "customer" && (
 <button onClick={() => openEditPrincipal(viewLoan)} title={t("editAmount") || "Edit amount"} className="absolute top-1.5 right-1.5 p-1 text-amber-600 hover:bg-amber-100 rounded-md transition-colors"><Pencil size={12} /></button>
 )}
 <p className="text-lg font-extrabold text-rose-700">PKR {money(viewLoan.amount)}</p>
 <p className="text-xs text-gray-500 mt-0.5">Total Borrowed</p>
 </div>
 <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-3 text-center">
 <p className="text-lg font-extrabold text-emerald-700">PKR {money(viewLoan.paidAmount)}</p>
 <p className="text-xs text-gray-500 mt-0.5">Repaid</p>
 </div>
 <div className="bg-amber-50 border border-amber-100 rounded-2xl p-3 text-center">
 <p className="text-lg font-extrabold text-amber-700">PKR {money(viewLoan.remainingAmount)}</p>
 <p className="text-xs text-gray-500 mt-0.5">Still Owed</p>
 </div>
 </div>

 <ProgressBar paid={viewLoan.paidAmount} total={viewLoan.amount} />

 {viewLoan.notes && (
 <div className="bg-gray-50 rounded-xl px-4 py-3 text-sm text-gray-600 italic">
 "{viewLoan.notes}"
 </div>
 )}

 {/* Borrowing history (top-ups) */}
 {viewBorrowings.length > 0 && (
 <div>
 <h3 className="font-bold text-gray-700 text-sm mb-2 flex items-center gap-1.5">
 <ArrowDownLeft size={14} /> {viewLoan.source === "customer" ? "Credit Added" : "Borrowing History"}
 </h3>
 <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
 {borrowingsPager.pageItems.map((b) => (
 <div key={b.id} className="flex items-center justify-between bg-rose-50/60 rounded-xl px-4 py-3 text-sm">
 <div>
 <p className="font-semibold text-rose-700">+ PKR {money(b.amount)}</p>
 <p className="text-xs text-gray-400">
 {b.date}{b.billNumber != null ? ` · Bill #${b.billNumber}` : ""}
 {Array.isArray(b.edits) && b.edits.length > 0 ? ` · ${t("edited") || "edited"}` : ""}
 </p>
 </div>
 <div className="flex items-center gap-2">
 {(b.note || b.notes) && <p className="text-xs text-gray-500 italic">{b.note || b.notes}</p>}
 {viewLoan.source !== "customer" && (
 <button onClick={() => openEditBorrowing(viewLoan, b)} title={t("editAmount") || "Edit amount"} className="p-1.5 text-amber-600 hover:bg-amber-100 rounded-lg transition-colors"><Pencil size={13} /></button>
 )}
 </div>
 </div>
 ))}
 </div>
 <Pagination page={borrowingsPager.page} totalPages={borrowingsPager.totalPages} from={borrowingsPager.from} to={borrowingsPager.to} total={borrowingsPager.total} onChange={borrowingsPager.setPage} />
 </div>
 )}

 {/* Repayments */}
 <div>
 <h3 className="font-bold text-gray-700 text-sm mb-2 flex items-center gap-1.5">
 <CreditCard size={14} /> {viewLoan.source === "customer" ? "Redeemed Against Bills" : "Repayment History"}
 </h3>
 {loadingRepayments ? (
 <div className="flex justify-center py-6">
 <RefreshCw size={16} className="animate-spin text-gray-300" />
 </div>
 ) : viewRepayments.length === 0 ? (
 <p className="text-center text-sm text-gray-400 py-6">{viewLoan.source === "customer" ? "None of this credit has been used against a bill yet." : "No repayments recorded yet."}</p>
 ) : (
 <>
 <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
 {repaymentsPager.pageItems.map((rep) => (
 <div key={rep.id} className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3 text-sm">
 <div>
 <p className="font-semibold text-gray-800">PKR {money(rep.amount)}</p>
 <p className="text-xs text-gray-400">{rep.date}{rep.billNumber != null ? ` · Bill #${rep.billNumber}` : ""}</p>
 </div>
 {(rep.note || rep.notes) && <p className="text-xs text-gray-500 italic">{rep.note || rep.notes}</p>}
 </div>
 ))}
 </div>
 <Pagination page={repaymentsPager.page} totalPages={repaymentsPager.totalPages} from={repaymentsPager.from} to={repaymentsPager.to} total={repaymentsPager.total} onChange={repaymentsPager.setPage} />
 </>
 )}
 </div>

 {/* Audit trail of amount corrections — kept for security, not printed */}
 {Array.isArray(viewLoan.editLog) && viewLoan.editLog.length > 0 && (
 <div>
 <h3 className="font-bold text-gray-700 text-sm mb-2 flex items-center gap-1.5">
 <AlertTriangle size={14} className="text-amber-500" /> {t("editHistory") || "Edit History"}
 </h3>
 <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
 {viewLoan.editLog.slice().reverse().map((ed, i) => (
 <div key={i} className="bg-amber-50/60 border border-amber-100 rounded-xl px-4 py-2.5 text-xs">
 <p className="font-semibold text-gray-700">
 <span dir="ltr">PKR {money(ed.from)} → PKR {money(ed.to)}</span>
 <span className="text-gray-400 font-normal"> · {ed.target === "principal" ? (t("totalBorrowed") || "Total Borrowed") : (t("borrowing") || "Borrowing")}</span>
 </p>
 <p className="text-gray-400">{ed.by || "—"} · {ed.at ? new Date(ed.at).toLocaleString("en-PK") : ""}</p>
 {ed.reason && <p className="text-gray-500 italic mt-0.5">"{ed.reason}"</p>}
 </div>
 ))}
 </div>
 </div>
 )}

 {viewLoan.source === "customer" ? (
 <button
 onClick={() => { setViewLoan(null); navigate("/admin/loans"); }}
 className="w-full py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors"
 >
 <ArrowUpRight size={16} /> Manage in Customer Loans
 </button>
 ) : viewLoan.status !== "paid" && (
 <button
 onClick={() => { setViewLoan(null); openRepay(viewLoan); }}
 className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors"
 >
 <TrendingUp size={16} /> Record Repayment
 </button>
 )}
 </div>
 </Modal>
 )}

 {viewLoan && sharingBorrow && (
 <ShareSheet
 elementId="borrow-print-area"
 title={`${tr("shareStatement", "Share statement")} \u2014 ${viewLoan.lenderName}`}
 subtitle={`${tr("stillOwed", "Still Owed")} PKR ${money(viewLoan.remainingAmount)}`}
 filenameBase={`borrowed-statement-${viewLoan.id}`}
 shareTitle={`${storeInfo?.name} \u2014 ${tr("borrowStatement", "Borrowed Statement")}`}
 message={[
 storeInfo?.name,
 `${tr("borrowStatement", "Borrowed Statement")} \u2014 ${viewLoan.lenderName}`,
 `${tr("date", "Date")}: ${new Date().toLocaleDateString("en-PK")}`,
 `${tr("totalBorrowed", "Total Borrowed")}: PKR ${money(viewLoan.amount)}`,
 `${tr("repaid", "Repaid")}: PKR ${money(viewLoan.paidAmount)}`,
 `${tr("stillOwed", "Still Owed")}: PKR ${money(viewLoan.remainingAmount)}`
 ].join("\n")}
 phone={viewLoan.phone || ""}
 phone2={viewLoan.phone2 || ""}
 onClose={() => setSharingBorrow(false)}
 t={t}
 />
 )}

 {/* ─── Edit Amount Modal (audited correction) ───────────────── */}
 {editTarget && (
 <Modal onClose={() => setEditTarget(null)} title={editTarget.kind === "principal" ? "Edit Borrowed Amount" : "Edit Borrowing"}>
 <div className="flex items-start gap-2 bg-amber-50 border border-amber-100 rounded-2xl p-3.5 mb-4">
 <AlertTriangle size={15} className="text-amber-600 flex-shrink-0 mt-0.5" />
 <p className="text-xs text-amber-800">{t("editLoanAuditNote") || "The original amount, who changed it and when are saved permanently for security."}</p>
 </div>
 {error && <ErrorBanner msg={error} />}
 <div className="space-y-4">
 <div className="bg-gray-50 rounded-xl px-4 py-3 flex justify-between text-sm">
 <span className="text-gray-500">{t("currentAmount") || "Current amount"}</span>
 <span className="font-extrabold text-gray-800" dir="ltr">PKR {money(editTarget.kind === "principal" ? editTarget.loan.amount : editTarget.borrowing.amount)}</span>
 </div>
 <Field label={`${t("correctedAmount") || "Corrected Amount"} (PKR) *`}>
 <Input type="number" value={editForm.amount} onChange={(v) => setEditForm({ ...editForm, amount: v })} placeholder="0" min="1" />
 </Field>
 {Number(editForm.amount) > 0 && (
 <div className="bg-gray-50 rounded-xl p-3 text-sm flex justify-between">
 <span className="text-gray-500">{t("newRemainingBalance") || "New remaining"}</span>
 <span className="font-extrabold text-rose-600" dir="ltr">
 PKR {money(Math.max(0, Number(editTarget.loan.remainingAmount || 0) - Number(editTarget.kind === "principal" ? editTarget.loan.amount : editTarget.borrowing.amount) + Number(editForm.amount || 0)))}
 </span>
 </div>
 )}
 <Field label={t("reason") || "Reason"}>
 <Input value={editForm.reason} onChange={(v) => setEditForm({ ...editForm, reason: v })} placeholder={t("reasonPlaceholder") || "e.g. entered 2000 instead of 1500"} />
 </Field>
 </div>
 <ModalFooter
 onCancel={() => setEditTarget(null)}
 onSave={handleEditAmount}
 saving={saving}
 saveLabel={t("saveCorrection") || "Save Correction"}
 color="rose"
 />
 </Modal>
 )}

 {/* ─── Delete Confirm ────────────────────────────────────────── */}
 {deleteTarget && (
 <Modal onClose={() => setDeleteTarget(null)} title="Delete Loan">
 <div className="flex flex-col items-center text-center py-2">
 <div className="w-14 h-14 bg-red-50 rounded-2xl flex items-center justify-center mb-3">
 <AlertTriangle size={28} className="text-red-500" />
 </div>
 <p className="text-gray-600 text-sm mb-4">
 This removes the loan from <strong>{deleteTarget.lenderName}</strong>
 {deleteTarget.remainingAmount > 0 &&
 ` with PKR ${money(deleteTarget.remainingAmount)} still outstanding`}. Its full
 repayment history is kept, and it can be restored from the Recycle Bin for 60 days.
 </p>
 <div className="w-full bg-gray-50 rounded-xl p-4 text-sm text-left space-y-2">
 <div className="flex justify-between">
 <span className="text-gray-500">Lender</span>
 <span className="font-semibold">{deleteTarget.lenderName}</span>
 </div>
 <div className="flex justify-between">
 <span className="text-gray-500">Outstanding</span>
 <span className="font-bold text-red-600">PKR {money(deleteTarget.remainingAmount)}</span>
 </div>
 </div>
 </div>
 <div className="flex gap-3 mt-5">
 <button
 onClick={() => setDeleteTarget(null)}
 className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50"
 >
 Cancel
 </button>
 <button
 onClick={handleDelete}
 disabled={saving}
 className="flex-1 py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 disabled:bg-gray-300 transition-colors"
 >
 {saving ? "Deleting…" : "Delete Loan"}
 </button>
 </div>
 </Modal>
 )}
 </div>
 );
}

/* ─── Reusable sub-components ───────────────────────────────────── */

function Modal({ children, onClose, title, wide = false }) {
 return (
 <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
 <div className={`bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl w-full ${wide ? "sm:max-w-lg" : "sm:max-w-md"} max-h-[92dvh] overflow-y-auto`}>
 <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-gray-100 sticky top-0 bg-white rounded-t-3xl z-10">
 <h2 className="text-lg font-extrabold text-gray-900">{title}</h2>
 <button onClick={onClose} className="w-8 h-8 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 transition-colors">
 <X size={16} />
 </button>
 </div>
 <div className="px-6 py-5">{children}</div>
 </div>
 </div>
 );
}

function Field({ label, children }) {
 return (
 <div>
 <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">{label}</label>
 {children}
 </div>
 );
}

function Input({ value, onChange, type = "text", placeholder, min, max, step }) {
 return (
 <input
 type={type}
 value={value}
 onChange={(e) => onChange(e.target.value)}
 placeholder={placeholder}
 min={min}
 max={max}
 step={step}
 className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:border-rose-400 focus:ring-2 focus:ring-rose-100 focus:outline-none bg-gray-50 focus:bg-white transition-all"
 />
 );
}

function ErrorBanner({ msg }) {
 return (
 <div className="flex items-center gap-2 bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl px-3.5 py-3">
 <AlertTriangle size={13} /> {msg}
 </div>
 );
}

function ModalFooter({ onCancel, onSave, saving, saveLabel, color = "rose" }) {
 const colors = {
 rose: "bg-rose-600 hover:bg-rose-700 shadow-rose-200",
 emerald: "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200",
 };
 return (
 <div className="flex gap-3 mt-6 pt-4 border-t border-gray-100">
 <button onClick={onCancel} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
 Cancel
 </button>
 <button
 onClick={onSave}
 disabled={saving}
 className={`flex-1 py-3 text-white rounded-xl font-bold shadow-md transition-all active:scale-[0.98] disabled:bg-gray-300 disabled:shadow-none ${colors[color]}`}
 >
 {saving ? "Saving…" : saveLabel}
 </button>
 </div>
 );
}
