import { TransferBillModal } from "./TransferBillModal.jsx";
import { useEffect, useMemo, useState } from "react";
import { useReceiptNumberSearch } from "../../hooks/useReceiptNumberSearch.js";
import { mergeReceiptResults, receiptMatchesSearch } from "../../utils/receiptLookup.js";
import { useSearchParams } from "react-router";
import { useApp, useLiveCollection } from "../../context/AppContext.jsx";
import { buildReceiptRecord } from "../../services/receiptService.js";
import { ReceiptModal } from "./ReceiptModal.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { EditBillModal } from "./EditBillModal.jsx";
import { Receipt, Printer, Pencil, Search, X, Banknote, Smartphone, Clock } from "lucide-react";

const money = (value) => (Number(value) || 0).toLocaleString();

// Bills are identified by their printed bill number; the Firestore document id
// is an implementation detail that only shows when a bill predates numbering.
function billLabel(item) {
  return item.billNumber != null ? `Bill #${item.billNumber}` : `#${String(item.id).slice(0, 8)}`;
}

function Receipts() {
  const { t, language, storeInfo, printerSettings } = useApp();
  const receipts = useLiveCollection("receipts");
  const isRTL = language === "ur";
  const [viewing, setViewing] = useState(null);
  const [transferring, setTransferring] = useState(null);
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState("");
  const lookup = useReceiptNumberSearch(query);
  const candidates = useMemo(() => mergeReceiptResults(receipts, lookup.receipts, query), [receipts, lookup.receipts, query]);
  // Set when arriving from a dashboard tile ("today's cash sales"), so the
  // drill-down lands on exactly the bills behind the number that was tapped.
  const [params, setParams] = useSearchParams();
  const dateFilter = params.get("date") || "";
  const tenderFilter = params.get("tender") || "";

  // Finding one old bill among hundreds is the whole job of this screen, and
  // paging through 12 at a time on a phone is not a way to do it.
  const filtered = useMemo(() => {
    return candidates.filter((item) => {
      if (dateFilter && item.date !== dateFilter) return false;
      if (tenderFilter === "cash" && !(Number(item.cashPaid) > 0)) return false;
      if (tenderFilter === "online" && !(Number(item.onlinePaid) > 0)) return false;
      if (tenderFilter === "loan") {
        const settled = (Number(item.cashPaid) || 0) + (Number(item.onlinePaid) || 0) + (Number(item.borrowDeduction) || 0);
        if (!((Number(item.netSubtotal) || 0) - settled > 0)) return false;
      }
      return receiptMatchesSearch(item, query);
    });
  }, [candidates, query, dateFilter, tenderFilter]);

  // Must reproduce the dashboard tile's arithmetic exactly, or tapping a
  // figure would land on a different one. In particular it sums `netSubtotal`
  // and derived credit — never `total`/`remaining`, which carry the customer's
  // previous balance and would double-count old debt as today's sale.
  const filteredTotal = useMemo(
    () => filtered.reduce((sum, r) => {
      if (tenderFilter === "cash") return sum + (Number(r.cashPaid) || 0);
      if (tenderFilter === "online") return sum + (Number(r.onlinePaid) || 0);
      if (tenderFilter === "loan") {
        const settled = (Number(r.cashPaid) || 0) + (Number(r.onlinePaid) || 0) + (Number(r.borrowDeduction) || 0);
        return sum + Math.max(0, (Number(r.netSubtotal) || 0) - settled);
      }
      return sum + (Number(r.netSubtotal) || 0);
    }, 0),
    [filtered, tenderFilter]
  );

  const TENDER_LABEL = { cash: "Cash", online: "Online", loan: "On loan" };
  const TENDER_ICON = { cash: Banknote, online: Smartphone, loan: Clock };
  const TenderIcon = TENDER_ICON[tenderFilter];

  const pager = usePagination(filtered, 12);
  useEffect(() => { pager.setPage(1); }, [query, dateFilter, tenderFilter]);

  const viewingReceipt = useMemo(() => {
    if (!viewing) return null;
    const current = candidates.find(item => item.id === viewing.id) || viewing;
    const preview = buildReceiptRecord(current, {
      generatedAt: current.generatedAt || current.createdAt || current.date || new Date().toISOString()
    });
    // A date-only legacy bill has no recorded time. Never stamp it with the
    // current date/time merely because the owner is reprinting it today.
    return !current.generatedAt && !current.createdAt ? { ...preview, displayDate: current.date, displayTime: "" } : preview;
  }, [viewing, candidates]);

  return (
    <div className="space-y-4 sm:space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">{t("receipts")}</h1>
        <p className="text-xs sm:text-sm text-gray-400 mt-0.5">
          {t("recentReceiptsCount", { count: receipts.length })}
        </p>
      </div>

      <>
        <div className="relative">
          <Search size={15} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("receiptSearchPlaceholder")}
            aria-label={t("receiptSearchPlaceholder")}
            className="w-full ps-10 pe-10 py-3 bg-white border border-gray-200 rounded-2xl text-sm shadow-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              aria-label={t("clearSearch")}
              className="absolute end-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center text-gray-500 hover:bg-gray-300 transition-colors"
            >
              <X size={12} />
            </button>
          )}
        </div>
        <p className="text-xs text-gray-500">{t("receiptArchiveSearchHint")}</p>
        {lookup.pending && <p role="status" className="text-sm text-emerald-700">{t("receiptArchiveSearching")}</p>}
        {lookup.failed && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex items-center justify-between gap-3">
          <span>{t("receiptArchiveSearchFailed")}</span><button type="button" onClick={lookup.retry} className="font-bold underline shrink-0">{t("retryReceiptLookup")}</button>
        </div>}
      </>

      {/* Arrived from a dashboard tile — say so plainly, show the total it adds
          up to, and make getting back out one tap. */}
      {(dateFilter || tenderFilter) && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-800 flex items-center gap-1.5 flex-wrap">
              {TenderIcon && <TenderIcon size={13} />}
              {tenderFilter ? `${TENDER_LABEL[tenderFilter]} bills` : "Bills"}
              {dateFilter && <span className="font-semibold text-emerald-700">· {dateFilter}</span>}
            </p>
            <p className="text-lg font-extrabold text-emerald-900 tabular-nums mt-0.5" dir="ltr">
              PKR {money(filteredTotal)}
              <span className="text-xs font-semibold text-emerald-700 ms-1.5">
                over {filtered.length} {filtered.length === 1 ? "bill" : "bills"}
              </span>
            </p>
          </div>
          <button
            onClick={() => setParams({}, { replace: true })}
            className="flex items-center gap-1 text-xs font-bold text-emerald-800 bg-white border border-emerald-200 hover:bg-emerald-100 px-2.5 py-2 rounded-lg transition-colors flex-shrink-0"
          >
            <X size={12} /> Clear
          </button>
        </div>
      )}

      {!query.trim() && receipts.length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <Receipt size={48} className="mx-auto mb-3 opacity-30" />
          <p>{t("noReceipts")}</p>
          <p className="text-sm mt-1">Process a sale and generate a bill to create a receipt</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <Search size={36} className="mx-auto mb-3 opacity-30" />
          <p className="font-semibold">
            {lookup.pending ? t("receiptArchiveSearching") : lookup.failed ? t("receiptArchiveSearchFailed") : query.trim() ? t("noReceiptSearchMatch", { query: query.trim() }) : t("noReceiptsForFilter")}
          </p>
          <p className="text-sm mt-1 text-gray-500">{t("receiptArchiveSearchHint")}</p>
          {(dateFilter || tenderFilter) && <button type="button" onClick={() => setParams({}, { replace: true })} className="mt-3 text-sm font-bold text-emerald-700 underline">{t("searchReceiptsWithoutFilters")}</button>}
        </div>
      ) : (
        <div className="space-y-2.5 sm:space-y-3">
          {pager.pageItems.map((item) => {
            const canEdit = !(Number(item.returnTotal) > 0);
            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-sm border border-gray-100"
              >
                {/* Identity + money. Stacks under the name on a phone rather
                    than fighting it for horizontal room. */}
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center flex-shrink-0">
                    <Receipt size={19} className="text-green-600" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-gray-800 truncate">{item.customerName}</p>
                    <p className="text-xs sm:text-sm text-gray-500 truncate">
                      {billLabel(item)} · {item.date}
                    </p>
                  </div>
                  <div className="text-end flex-shrink-0">
                    <p className="font-bold text-gray-800 tabular-nums" dir="ltr">PKR {money(item.total)}</p>
                    {/* How it was settled, at a glance — the same split the
                        dashboard tiles are built from. */}
                    <div className="flex items-center gap-1.5 justify-end flex-wrap mt-0.5">
                      {Number(item.cashPaid) > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700" dir="ltr">
                          <Banknote size={10} /> {money(item.cashPaid)}
                        </span>
                      )}
                      {Number(item.onlinePaid) > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-sky-700" dir="ltr">
                          <Smartphone size={10} /> {money(item.onlinePaid)}
                        </span>
                      )}
                      {item.remaining > 0 ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-red-600" dir="ltr">
                          <Clock size={10} /> {money(item.remaining)}
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-green-600">Paid in full</span>
                      )}
                    </div>
                  </div>
                </div>

                {item.transfers?.length > 0 && (
                  <details className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                    <summary className="cursor-pointer font-bold">{isRTL ? "بل کی منتقلی کا ریکارڈ (صرف دکان کے لیے)" : "Bill transfer history (internal)"} · {item.transfers.length}</summary>
                    {item.transfers.map((entry, index) => (
                      <div key={index} className="mt-2 border-t border-amber-200 pt-2">
                        <p className="font-semibold">{entry.fromCustomerName} → {entry.toCustomerName}</p>
                        <p>{entry.reason}</p>
                        <p>{entry.by} · {new Date(entry.at).toLocaleString(isRTL ? "ur-PK" : "en-PK")}</p>
                      </div>
                    ))}
                  </details>
                )}

                {/* Full-width tap targets on mobile; compact and right-aligned
                    once there's room for them beside the summary. */}
                <div className="flex items-center gap-2 mt-3 pt-3 border-t border-gray-100 sm:justify-end">
                  {/* Editing is blocked once goods have come back — that
                      reconciliation belongs to Returns, not to a correction. */}
                  {canEdit && (
                    <button
                      onClick={() => setEditing(item)}
                      className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 bg-gray-50 hover:bg-gray-100 text-gray-700 px-3 py-2.5 sm:py-2 rounded-xl text-sm font-medium transition-colors"
                      title="Correct this bill"
                    >
                      <Pencil size={15} />
                      Edit
                    </button>
                  )}
                  {canEdit && <button type="button" onClick={() => setTransferring(item)} className="flex-1 sm:flex-initial rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-900 hover:bg-amber-100">{isRTL ? "منتقل کریں" : "Transfer"}</button>}
                  <button
                    onClick={() => setViewing(item)}
                    className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 bg-green-50 hover:bg-green-100 text-green-700 px-3 py-2.5 sm:py-2 rounded-xl text-sm font-medium transition-colors"
                  >
                    <Printer size={15} />
                    {t("print")}
                  </button>
                </div>
              </div>
            );
          })}
          <Pagination
            page={pager.page}
            totalPages={pager.totalPages}
            from={pager.from}
            to={pager.to}
            total={pager.total}
            onChange={pager.setPage}
            className="bg-white rounded-2xl border border-gray-100 shadow-sm"
          />
        </div>
      )}

      {/* The receipts listener streams the corrected bill straight back into
          the list, so there's nothing to reconcile here on save. */}
      {transferring && <TransferBillModal receipt={transferring} onClose={() => setTransferring(null)} />}
      {editing && <EditBillModal receipt={editing} onClose={() => setEditing(null)} />}

      {viewingReceipt && (
        <ReceiptModal
          receipt={viewingReceipt}
          storeInfo={storeInfo}
          printerSettings={printerSettings}
          onClose={() => setViewing(null)}
          onEdit={
            Number(viewingReceipt.returnTotal) > 0
              ? undefined
              : () => { setEditing(viewingReceipt); setViewing(null); }
          }
          t={t}
          isRTL={isRTL}
        />
      )}
    </div>
  );
}

export { Receipts };
