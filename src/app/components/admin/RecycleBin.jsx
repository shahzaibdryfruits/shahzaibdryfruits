import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp, useLiveCollection } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { fetchDeletedBorrowedLoans, restoreBorrowedLoan } from "../../services/borrowedLoanService.js";
import { Trash2, RotateCcw, Users, Package, UserCog, Receipt, ArrowDownLeft } from "lucide-react";

const RETENTION_DAYS = 60;

// Every soft-deletable collection in one screen. Adding a type here is all it
// takes to surface a new collection — the restore path is shared.
const TYPES = [
  { key: "customers", label: "Customers", icon: Users, collection: "customers" },
  { key: "products", label: "Products", icon: Package, collection: "products" },
  { key: "receipts", label: "Receipts", icon: Receipt, collection: "receipts" },
  { key: "employees", label: "Employees", icon: UserCog, collection: "employees" },
  // Borrowed loans aren't live-subscribed anywhere (BorrowedLoans.jsx fetches
  // on demand), so this tab loads its own list rather than splitting a snapshot.
  { key: "borrowedLoans", label: "Borrowed Loans", icon: ArrowDownLeft, collection: "borrowedLoans" }
];

function daysLeft(deletedAt) {
  if (!deletedAt) return null;
  const time = new Date(deletedAt).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, RETENTION_DAYS - Math.floor((Date.now() - time) / 86400000));
}

function formatWhen(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

// Each collection describes itself differently — this is the one place that
// knows how to label a row of any type.
function describe(type, record) {
  if (type === "customers") {
    return { title: record.name || "Unknown", detail: [record.phone, record.location].filter(Boolean).join(" · ") };
  }
  if (type === "products") {
    return { title: record.name || "Unknown", detail: [record.company, record.category].filter(Boolean).join(" · ") };
  }
  if (type === "receipts") {
    const label = record.billNumber != null ? `Bill #${record.billNumber}` : `Receipt ${String(record.id).slice(0, 8)}`;
    return { title: label, detail: [record.customerName, record.date].filter(Boolean).join(" · ") };
  }
  if (type === "borrowedLoans") {
    const outstanding = Number(record.remainingAmount) || 0;
    return {
      title: record.lenderName || "Unknown lender",
      detail: [outstanding > 0 ? `PKR ${outstanding.toLocaleString()} outstanding` : "Settled", record.dateTaken]
        .filter(Boolean)
        .join(" · ")
    };
  }
  return { title: record.name || "Unknown", detail: [record.email, record.role].filter(Boolean).join(" · ") };
}

function RecycleBin() {
  const { deletedCustomers, deletedProducts, deletedEmployees, deletedReceipts, restoreRecord, showSuccess, showError } = useApp();
  // Receipts are lazily subscribed — without this the tab would always read
  // empty because nothing else on this screen opens that listener.
  useLiveCollection("receipts");

  const [activeType, setActiveType] = useState("customers");
  const [restoringId, setRestoringId] = useState(null);
  const [deletedLoans, setDeletedLoans] = useState([]);

  const loadDeletedLoans = useCallback(async () => {
    try {
      setDeletedLoans(await fetchDeletedBorrowedLoans());
    } catch {
      // Non-fatal: the other tabs still work, and the count simply shows 0.
      setDeletedLoans([]);
    }
  }, []);

  useEffect(() => {
    loadDeletedLoans();
  }, [loadDeletedLoans]);

  const byType = useMemo(
    () => ({
      customers: deletedCustomers || [],
      products: deletedProducts || [],
      receipts: deletedReceipts || [],
      employees: deletedEmployees || [],
      borrowedLoans: deletedLoans
    }),
    [deletedCustomers, deletedProducts, deletedReceipts, deletedEmployees, deletedLoans]
  );

  const rows = useMemo(() => {
    const list = [...(byType[activeType] || [])];
    // Most recently deleted first — that's what someone undoing a mistake wants.
    return list.sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
  }, [byType, activeType]);

  const pager = usePagination(rows, 12);
  const active = TYPES.find((type) => type.key === activeType);

  const handleRestore = async (record) => {
    setRestoringId(record.id);
    try {
      if (activeType === "borrowedLoans") {
        // Not part of the live-snapshot set, so it restores through its own
        // service and this tab re-fetches to reflect the change.
        await restoreBorrowedLoan(record.id);
        await loadDeletedLoans();
      } else {
        await restoreRecord(active.collection, record.id);
      }
      showSuccess?.(`${describe(activeType, record).title} restored`);
    } catch (err) {
      showError?.(err instanceof Error ? err.message : "Failed to restore.");
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="h-full flex flex-col gap-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">Recycle Bin</h1>
        <p className="text-sm text-gray-500 mt-1">
          Deleted items stay here for {RETENTION_DAYS} days and can be restored. After that they're removed from the
          database permanently — a copy is kept in the Google Sheet archive, filed by month.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {TYPES.map(({ key, label, icon: Icon }) => {
          const count = (byType[key] || []).length;
          const isActive = key === activeType;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveType(key)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold border transition-colors ${
                isActive
                  ? "bg-emerald-600 text-white border-emerald-600"
                  : "bg-white text-gray-600 border-gray-200 hover:border-emerald-200 hover:text-emerald-700"
              }`}
            >
              <Icon size={15} />
              {label}
              {count > 0 && (
                <span className={`text-xs font-bold px-1.5 py-0.5 rounded-md ${isActive ? "bg-white/20" : "bg-gray-100 text-gray-500"}`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0">
        <div className="flex flex-col bg-white rounded-2xl border border-gray-100 shadow-sm h-full">
          <div className="flex-1 overflow-y-auto divide-y divide-gray-50">
            {rows.length === 0 ? (
              <div className="text-center py-16 text-gray-400 px-4">
                <Trash2 size={40} className="mx-auto mb-3 opacity-30" />
                <p className="text-sm">Nothing deleted in {active.label.toLowerCase()}</p>
              </div>
            ) : (
              pager.pageItems.map((record) => {
                const { title, detail } = describe(activeType, record);
                const left = daysLeft(record.deletedAt);
                return (
                  <div key={record.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-800 truncate">{title}</p>
                      {detail && <p className="text-xs text-gray-500 mt-0.5 truncate">{detail}</p>}
                      <p className="text-xs text-gray-400 mt-0.5">
                        Deleted {formatWhen(record.deletedAt)}
                        {record.deletedBy ? ` by ${record.deletedBy}` : ""}
                      </p>
                      <p className={`text-xs mt-1 font-medium ${left !== null && left <= 7 ? "text-red-600" : "text-amber-600"}`}>
                        {left === null
                          ? "Pending permanent deletion"
                          : left > 0
                            ? `${left} day${left === 1 ? "" : "s"} left to restore`
                            : "Removing today"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestore(record)}
                      disabled={restoringId === record.id}
                      className="flex-shrink-0 flex items-center gap-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white px-3 py-2 rounded-xl transition-colors"
                    >
                      <RotateCcw size={13} />
                      {restoringId === record.id ? "Restoring…" : "Restore"}
                    </button>
                  </div>
                );
              })
            )}
          </div>
          {rows.length > 0 && (
            <Pagination
              page={pager.page}
              totalPages={pager.totalPages}
              from={pager.from}
              to={pager.to}
              total={pager.total}
              onChange={pager.setPage}
              className="border-t border-gray-100"
            />
          )}
        </div>
      </div>
    </div>
  );
}

export { RecycleBin };
