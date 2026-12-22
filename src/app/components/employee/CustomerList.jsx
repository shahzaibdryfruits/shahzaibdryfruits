import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { useApp } from "../../context/AppContext.jsx";
import { Search, Users, Phone, CreditCard, User, ChevronDown, ChevronUp, Calendar, X, Trash2, RotateCcw } from "lucide-react";

const DELETED_CUSTOMER_RETENTION_DAYS = 60;

function daysLeftUntilPurge(deletedAt) {
  if (!deletedAt) return null;
  const deletedTime = new Date(deletedAt).getTime();
  if (Number.isNaN(deletedTime)) return null;
  const elapsedDays = Math.floor((Date.now() - deletedTime) / 86400000);
  return Math.max(0, DELETED_CUSTOMER_RETENTION_DAYS - elapsedDays);
}

function safeNumber(value) {
 const n = Number(value);
 return Number.isFinite(n) ? n : 0;
}

function safeText(value, fallback = "") {
 if (value == null || value === "") return fallback;
 return String(value);
}

function normalizeCustomer(customer) {
 if (!customer) return null;
 return {
 id: safeText(customer.id, "—"),
 name: safeText(customer.name, "Unknown"),
 phone: safeText(customer.phone),
 phone2: safeText(customer.phone2),
 totalBills: safeNumber(customer.totalBills),
 totalPaid: safeNumber(customer.totalPaid),
 remainingLoan: safeNumber(customer.remainingLoan),
 loanDueDate: customer.loanDueDate ? safeText(customer.loanDueDate) : null,
 bills: Array.isArray(customer.bills) ? customer.bills : [],
 createdAt: customer.createdAt ?? null,
 updatedAt: customer.updatedAt ?? null,
 deletedAt: customer.deletedAt ?? null,
 deletedBy: customer.deletedBy ?? null
 };
}

function formatMoney(value) {
 return safeNumber(value).toLocaleString();
}

function formatDate(value) {
 if (!value) return null;
 const date = new Date(value);
 if (Number.isNaN(date.getTime())) return safeText(value);
 return date.toLocaleString();
}

function CustomerList() {
 const { t, customers, deletedCustomers, deleteCustomer, restoreCustomer, showSuccess, showError } = useApp();
 const location = useLocation();
 const isAdminView = location.pathname.startsWith("/admin");
 const [query, setQuery] = useState("");
 const [selectedCustomer, setSelectedCustomer] = useState(null);
 const [expandedBill, setExpandedBill] = useState(null);
 const [showDeleted, setShowDeleted] = useState(false);
 const [restoringId, setRestoringId] = useState(null);
 const [deleteTarget, setDeleteTarget] = useState(null);
 const [deleting, setDeleting] = useState(false);

 const normalizedCustomers = useMemo(
 () => customers.map((c) => normalizeCustomer(c)).filter(Boolean),
 [customers]
 );

 const normalizedDeletedCustomers = useMemo(
 () => (deletedCustomers || []).map((c) => normalizeCustomer(c)).filter(Boolean),
 [deletedCustomers]
 );

 useEffect(() => {
   const customerId = new URLSearchParams(location.search).get("customer");
   if (customerId) setSelectedCustomer(normalizedCustomers.find((customer) => customer.id === customerId) || null);
 }, [location.search, normalizedCustomers]);

 const handleRestore = async (customer) => {
 setRestoringId(customer.id);
 try {
 await restoreCustomer(customer.id);
 showSuccess?.(`${customer.name} restored`);
 } catch (err) {
 showError?.(err instanceof Error ? err.message : "Failed to restore customer.");
 } finally {
 setRestoringId(null);
 }
 };

 const handleDelete = async () => {
 if (!deleteTarget) return;
 setDeleting(true);
 try {
 await deleteCustomer(deleteTarget.id);
 showSuccess?.(`${deleteTarget.name} deleted — recoverable for 60 days`);
 setDeleteTarget(null);
 setSelectedCustomer(null);
 } catch (err) {
 showError?.(err instanceof Error ? err.message : "Failed to delete customer.");
 } finally {
 setDeleting(false);
 }
 };

 const filteredCustomers = useMemo(() => {
 const q = query.trim().toLowerCase();
 const list = q
 ? normalizedCustomers.filter((c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q) || c.phone2.toLowerCase().includes(q))
 : normalizedCustomers;
 return [...list].sort((a, b) => a.name.localeCompare(b.name));
 }, [normalizedCustomers, query]);

 const pager = usePagination(filteredCustomers, 15);

 const selected = useMemo(
 () => (selectedCustomer ? normalizeCustomer(selectedCustomer) : null),
 [selectedCustomer]
 );
 const billsPager = usePagination(selected?.bills || [], 8);

 const hasLoan = (customer) => safeNumber(customer?.remainingLoan) > 0;

 const handleSelect = (customer) => {
 setSelectedCustomer(customer);
 setExpandedBill(null);
 };

 return (
 // Fixed-height panel with its own scroll only from lg up. On a phone that
 // nested scroller becomes a cramped window inside the page scroller, so the
 // list is left to flow naturally instead.
 <div className="lg:h-full flex flex-col gap-4">
 <div className="flex items-center justify-between gap-2 sm:gap-3">
 <h1 className="text-xl sm:text-2xl font-bold text-gray-800 min-w-0 truncate">{showDeleted ? "Deleted Customers" : t("customerList")}</h1>
 {isAdminView && (
 <button
 type="button"
 onClick={() => setShowDeleted((prev) => !prev)}
 className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 sm:px-3 py-2 rounded-xl border transition-colors flex-shrink-0 ${showDeleted ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100"}`}
 >
 {showDeleted ? <Users size={14} /> : <Trash2 size={14} />}
 {/* The full label is redundant next to the page title on a phone */}
 <span className="sm:hidden">{showDeleted ? "Active" : `Deleted${normalizedDeletedCustomers.length ? ` (${normalizedDeletedCustomers.length})` : ""}`}</span>
 <span className="hidden sm:inline">{showDeleted ? "Back to Active" : `Deleted Customers${normalizedDeletedCustomers.length ? ` (${normalizedDeletedCustomers.length})` : ""}`}</span>
 </button>
 )}
 </div>

 {showDeleted && isAdminView ? (
 <div className="lg:flex-1 lg:min-h-0">
 <div className="flex flex-col bg-white rounded-2xl border border-gray-100 shadow-sm lg:h-full">
 <div className="p-4 border-b border-gray-100">
 <p className="text-xs text-gray-400">
 Deleted customers are kept for 60 days and can be restored here. After 60 days they're removed permanently (a backup stays in the Google Sheet).
 </p>
 </div>
 <div className="lg:flex-1 lg:overflow-y-auto divide-y divide-gray-50">
 {normalizedDeletedCustomers.length === 0 ? (
 <div className="text-center py-16 text-gray-400 px-4">
 <Trash2 size={40} className="mx-auto mb-3 opacity-30" />
 <p className="text-sm">No deleted customers</p>
 </div>
 ) : (
 normalizedDeletedCustomers.map((customer) => {
 const daysLeft = daysLeftUntilPurge(customer.deletedAt);
 return (
 <div key={customer.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
 <div className="min-w-0">
 <p className="font-semibold text-gray-800 truncate">{customer.name}</p>
 <p className="text-xs text-gray-500 mt-0.5 font-mono">{customer.id}</p>
 <p className="text-xs text-gray-500 mt-0.5">{[customer.phone, customer.phone2].filter(Boolean).join(" / ") || "—"}</p>
 <p className="text-xs mt-1 font-medium text-red-500">
 {daysLeft === null ? "Pending permanent deletion" : daysLeft > 0 ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left to restore` : "Purging soon"}
 </p>
 </div>
 <button
 type="button"
 onClick={() => handleRestore(customer)}
 disabled={restoringId === customer.id}
 className="flex-shrink-0 flex items-center gap-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white px-3 py-2 rounded-xl transition-colors"
 >
 <RotateCcw size={13} />
 {restoringId === customer.id ? "Restoring…" : "Restore"}
 </button>
 </div>
 );
 })
 )}
 </div>
 </div>
 </div>
 ) : (
 <div className="lg:flex-1 lg:min-h-0">
 <div className="flex flex-col bg-white rounded-2xl border border-gray-100 shadow-sm lg:h-full">
 <div className="p-4 border-b border-gray-100">
 <div className="relative">
 <Search size={17} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
 <input
 type="text"
 value={query}
 onChange={(e) => setQuery(e.target.value)}
 placeholder={t("searchCustomerByName")}
 className="w-full ps-10 pe-4 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white"
 />
 </div>
 <p className="text-xs text-gray-400 mt-2">
 {filteredCustomers.length} {filteredCustomers.length === 1 ? "customer" : "customers"}
 </p>
 </div>

 <div className="lg:flex-1 lg:overflow-y-auto divide-y divide-gray-50">
 {filteredCustomers.length === 0 ? (
 <div className="text-center py-16 text-gray-400 px-4">
 <Users size={40} className="mx-auto mb-3 opacity-30" />
 <p className="text-sm">{query ? t("noCustomerFound") : t("noCustomersYet")}</p>
 </div>
 ) : (
 pager.pageItems.map((customer) => {
 const isSelected = selected?.id === customer.id;
 const loan = hasLoan(customer);

 return (
 <button
 key={customer.id}
 type="button"
 onClick={() => handleSelect(customer)}
 className={`w-full text-left px-4 py-3.5 hover:bg-emerald-50 transition-colors ${isSelected ? "bg-emerald-50 border-l-4 border-emerald-600" : "border-l-4 border-transparent"}`}
 >
 <div className="flex items-start justify-between gap-2">
 <div className="min-w-0">
 <p className="font-semibold text-gray-800 truncate">{customer.name}</p>
 <p className="text-xs text-gray-500 mt-0.5 font-mono">{customer.id}</p>
 <p className="text-xs text-gray-500 mt-0.5">{[customer.phone, customer.phone2].filter(Boolean).join(" / ") || "—"}</p>
 </div>
 {loan && (
 <span className="flex-shrink-0 text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-1 rounded-lg whitespace-nowrap">
 {t("loanCustomer")}
 </span>
 )}
 </div>
 </button>
 );
 })
 )}
 </div>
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
 </div>
 )}

 {selected && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={() => setSelectedCustomer(null)}>
 <div className="glass-card w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[92dvh] overflow-y-auto relative" onClick={(e) => e.stopPropagation()}>
 <button onClick={() => setSelectedCustomer(null)} className="absolute top-3 end-3 z-10 w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center"><X size={16} /></button>
 <div className="p-4 sm:p-6">
 <div className="flex items-start gap-3 sm:gap-4 mb-5 sm:mb-6 pe-10">
 <div className="w-12 h-12 sm:w-14 sm:h-14 bg-emerald-100 rounded-2xl flex items-center justify-center flex-shrink-0">
 <User size={26} className="text-emerald-600" />
 </div>
 <div className="min-w-0 flex-1">
 <h2 className="text-lg sm:text-xl font-bold text-gray-800 break-words">{selected.name}</h2>
 <p className="text-xs sm:text-sm text-gray-500 font-mono mt-0.5 break-all">ID: {selected.id}</p>
 {hasLoan(selected) && (
 <span className="inline-flex items-center gap-1 mt-2 text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-1 rounded-lg">
 <CreditCard size={12} />
 {t("loanCustomer")}
 </span>
 )}
 </div>
 {isAdminView && (
 <button
 type="button"
 onClick={() => setDeleteTarget(selected)}
 className="flex-shrink-0 flex items-center gap-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 px-2.5 py-2 rounded-xl transition-colors"
 title={t("deleteCustomer")}
 >
 <Trash2 size={13} />
 {t("delete")}
 </button>
 )}
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
 <div className="bg-gray-50 rounded-xl p-4">
 <div className="flex items-center gap-2 text-gray-500 text-xs font-semibold uppercase tracking-wide mb-1">
 <Phone size={14} />
 {t("customerPhone")}
 </div>
 <p className="text-gray-800 font-medium">{[selected.phone, selected.phone2].filter(Boolean).join(" / ") || "—"}</p>
 </div>
 <div className="bg-gray-50 rounded-xl p-4">
 <div className="flex items-center gap-2 text-gray-500 text-xs font-semibold uppercase tracking-wide mb-1">
 <Users size={14} />
 {t("customerId")}
 </div>
 <p className="text-gray-800 font-medium font-mono">{selected.id}</p>
 </div>
 </div>

 {/* Stays 3-up on a phone — stacking three stat cards pushed the loan
 history, the reason most people open this sheet, below the fold. */}
 <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-5 sm:mb-6">
 <div className="bg-blue-50 rounded-xl p-2.5 sm:p-4 text-center border border-blue-100">
 <p className="text-xl sm:text-2xl font-bold text-blue-600">{selected.totalBills}</p>
 <p className="text-[10px] sm:text-xs text-gray-500 mt-1 leading-tight">{t("totalBills")}</p>
 </div>
 <div className="bg-green-50 rounded-xl p-2.5 sm:p-4 text-center border border-green-100">
 <p className="text-sm sm:text-lg font-bold text-green-600 tabular-nums break-words" dir="ltr">PKR {formatMoney(selected.totalPaid)}</p>
 <p className="text-[10px] sm:text-xs text-gray-500 mt-1 leading-tight">{t("totalPaid")}</p>
 </div>
 <div
 className={`rounded-xl p-2.5 sm:p-4 text-center border ${hasLoan(selected) ? "bg-red-50 border-red-100" : "bg-gray-50 border-gray-100"}`}
 >
 <p className={`text-sm sm:text-lg font-bold tabular-nums break-words ${hasLoan(selected) ? "text-red-600" : "text-gray-700"}`} dir="ltr">
 PKR {formatMoney(selected.remainingLoan)}
 </p>
 <p className="text-[10px] sm:text-xs text-gray-500 mt-1 leading-tight">{t("remainingAmount")}</p>
 </div>
 </div>

 {(selected.loanDueDate || selected.createdAt || selected.updatedAt) && (
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
 {selected.loanDueDate && (
 <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
 <div className="flex items-center gap-2 text-amber-700 text-xs font-semibold mb-1">
 <Calendar size={14} />
 {t("dueDate")}
 </div>
 <p className="text-sm text-amber-800">{selected.loanDueDate}</p>
 </div>
 )}
 {selected.createdAt && (
 <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3">
 <p className="text-xs text-gray-500 font-semibold mb-1">Created</p>
 <p className="text-sm text-gray-700">{formatDate(selected.createdAt)}</p>
 </div>
 )}
 {selected.updatedAt && (
 <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3">
 <p className="text-xs text-gray-500 font-semibold mb-1">Last updated</p>
 <p className="text-sm text-gray-700">{formatDate(selected.updatedAt)}</p>
 </div>
 )}
 </div>
 )}

 <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
 <div className="p-4 border-b border-gray-100 bg-gray-50">
 <h3 className="font-bold text-gray-700">{t("loanHistory")}</h3>
 </div>
 <div className="divide-y divide-gray-50">
 {selected.bills.length === 0 ? (
 <p className="text-center py-8 text-gray-400 text-sm">No bills found</p>
 ) : (
 billsPager.pageItems.map((bill, index) => {
 const billId = safeText(bill?.id, `bill-${index}`);
 const billItems = Array.isArray(bill?.items) ? bill.items : [];
 const billTotal = safeNumber(bill?.total);
 const billPaid = safeNumber(bill?.paid);
 const billRemaining = safeNumber(bill?.remaining);
 const isExpanded = expandedBill === billId;

 return (
 <div key={billId}>
 <button
 type="button"
 onClick={() => setExpandedBill(isExpanded ? null : billId)}
 className="w-full flex items-center justify-between gap-2 p-3 sm:p-4 hover:bg-gray-50 text-left"
 >
 <div className="min-w-0">
 <p className="font-medium text-gray-800 text-sm sm:text-base truncate">Bill #{billId}</p>
 <p className="text-xs sm:text-sm text-gray-500">{safeText(bill?.date, "—")}</p>
 </div>
 <div className="flex items-center gap-2 sm:gap-4 flex-shrink-0">
 <div className="text-end">
 <p className="font-bold text-gray-800 text-sm sm:text-base tabular-nums" dir="ltr">PKR {formatMoney(billTotal)}</p>
 {billRemaining > 0 && (
 <p className="text-xs text-red-500 tabular-nums" dir="ltr">
 {t("remaining")}: PKR {formatMoney(billRemaining)}
 </p>
 )}
 </div>
 {isExpanded ? (
 <ChevronUp size={18} className="text-gray-400" />
 ) : (
 <ChevronDown size={18} className="text-gray-400" />
 )}
 </div>
 </button>
 {isExpanded && (
 // Scrolls inside its own box — long item names would otherwise
 // push the whole sheet sideways on a phone.
 <div className="px-3 sm:px-4 pb-4 bg-gray-50 overflow-x-auto">
 <table className="w-full text-xs sm:text-sm min-w-[280px]">
 <thead>
 <tr className="text-gray-500 border-b border-gray-100">
 <th className="text-left py-2">Item</th>
 <th className="text-center py-2">Qty</th>
 <th className="text-right py-2">Price</th>
 </tr>
 </thead>
 <tbody>
 {billItems.length === 0 ? (
 <tr>
 <td colSpan={3} className="py-3 text-center text-gray-400">
 No line items
 </td>
 </tr>
 ) : (
 billItems.map((item, i) => {
 const qty = safeNumber(item?.qty ?? item?.quantity);
 const price = safeNumber(item?.price);
 return (
 <tr key={i} className="border-b border-gray-100">
 <td className="py-2 text-gray-800">{safeText(item?.name, "—")}</td>
 <td className="py-2 text-center text-gray-600">{qty}</td>
 <td className="py-2 text-right font-medium">PKR {formatMoney(price * qty)}</td>
 </tr>
 );
 })
 )}
 </tbody>
 <tfoot>
 <tr>
 <td colSpan={2} className="pt-2 font-bold text-gray-700">
 {t("total")}
 </td>
 <td className="pt-2 text-right font-bold text-gray-800">PKR {formatMoney(billTotal)}</td>
 </tr>
 <tr>
 <td colSpan={2} className="text-green-600 font-medium">
 {t("paid")}
 </td>
 <td className="text-right text-green-600 font-medium">PKR {formatMoney(billPaid)}</td>
 </tr>
 {billRemaining > 0 && (
 <tr>
 <td colSpan={2} className="text-red-500 font-medium">
 {t("remaining")}
 </td>
 <td className="text-right text-red-500 font-medium">PKR {formatMoney(billRemaining)}</td>
 </tr>
 )}
 </tfoot>
 </table>
 </div>
 )}
 </div>
 );
 })
 )}
 </div>
 <Pagination page={billsPager.page} totalPages={billsPager.totalPages} from={billsPager.from} to={billsPager.to} total={billsPager.total} onChange={billsPager.setPage} />
 </div>
 </div>
 </div>
 </div>
 )}

 {deleteTarget && (
 <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4" onClick={() => !deleting && setDeleteTarget(null)}>
 <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-6" onClick={(e) => e.stopPropagation()}>
 <div className="flex flex-col items-center text-center mb-5">
 <div className="w-14 h-14 bg-red-50 rounded-2xl flex items-center justify-center mb-3">
 <Trash2 size={26} className="text-red-500" />
 </div>
 <h2 className="text-xl font-extrabold text-gray-900 mb-1">{t("deleteCustomer")}</h2>
 <p className="text-gray-500 text-sm">The customer moves to Deleted Customers and can be restored for 60 days, after which it's removed permanently.</p>
 </div>
 <div className="bg-gray-50 rounded-xl p-4 mb-5 space-y-2 text-sm">
 <div className="flex justify-between">
 <span className="text-gray-500">{t("customerName")}</span>
 <span className="font-semibold">{deleteTarget.name}</span>
 </div>
 {hasLoan(deleteTarget) && (
 <div className="flex justify-between">
 <span className="text-gray-500">{t("remainingAmount")}</span>
 <span className="font-extrabold text-red-600">PKR {formatMoney(deleteTarget.remainingLoan)}</span>
 </div>
 )}
 </div>
 <div className="flex gap-3">
 <button onClick={() => setDeleteTarget(null)} disabled={deleting} className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition">{t("cancel")}</button>
 <button onClick={handleDelete} disabled={deleting} className="flex-1 py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 disabled:bg-gray-300 transition">
 {deleting ? "Deleting…" : t("delete")}
 </button>
 </div>
 </div>
 </div>
 )}
 </div>
 );
}

export { CustomerList };
