import { useMemo, useState } from "react";
import { useApp, useLiveCollection } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import {
  Undo2, Search, Receipt as ReceiptIcon, X, AlertTriangle,
  CheckCircle2, Printer, RotateCcw, Wallet, CreditCard
} from "lucide-react";

function money(value) {
  return Number(value || 0).toLocaleString();
}
function lineKey(productId, category, kind) {
  return `${productId}|${category || "standard"}|${kind === "cotton" ? "cotton" : "piece"}`;
}
const KIND_LABEL = { piece: "Piece", cotton: "Cotton" };
function statusBadge(status) {
  if (status === "fully_returned")
    return { label: "Fully returned", cls: "bg-red-50 text-red-600 border-red-200" };
  if (status === "partially_returned")
    return { label: "Partially returned", cls: "bg-amber-50 text-amber-700 border-amber-200" };
  return { label: "Active", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
}

function ReturnsManager() {
  const { t, language, customers, processReturn, showSuccess, showError } = useApp();
  const receipts = useLiveCollection("receipts");
  const returns = useLiveCollection("returns");
  const isRTL = language === "ur";

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [qtyMap, setQtyMap] = useState({});      // lineKey -> qty string
  const [refundMode, setRefundMode] = useState(null); // "loan" | "cash" | null
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);    // completed return doc

  const term = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!term) return receipts;
    return receipts.filter((r) => {
      const bill = r.billNumber != null ? String(r.billNumber) : "";
      return (
        r.id.toLowerCase().includes(term) ||
        bill.includes(term) ||
        (r.customerName || "").toLowerCase().includes(term) ||
        (r.customerPhone || "").toLowerCase().includes(term)
      );
    });
  }, [receipts, term]);
  const resultsPager = usePagination(filtered, 12);
  const returnsPager = usePagination(returns, 8);

  const selected = useMemo(
    () => receipts.find((r) => r.id === selectedId) || null,
    [receipts, selectedId]
  );

  // bought / already-returned / returnable per receipt line
  const lines = useMemo(() => {
    if (!selected) return [];
    const grouped = new Map();
    selected.items.forEach((item) => {
      const kind = item.kind === "cotton" ? "cotton" : "piece";
      const key = lineKey(item.productId, item.category, kind);
      const existing = grouped.get(key);
      grouped.set(key, {
        key,
        productId: item.productId,
        name: item.name,
        category: item.category || "standard",
        kind,
        price: Number(item.price) || 0,
        bought: (existing?.bought || 0) + (Number(item.qty) || 0)
      });
    });
    return Array.from(grouped.values()).map((line) => {
      const returned = Number(selected.returnedItems?.[line.key] || 0);
      return { ...line, returned, returnable: line.bought - returned };
    });
  }, [selected]);

  const customer = useMemo(
    () => (selected?.customerId ? customers.find((c) => c.id === selected.customerId) : null),
    [customers, selected]
  );
  const customerLoan = Number(customer?.remainingLoan || 0);

  const refundTotal = useMemo(
    () =>
      lines.reduce((sum, line) => {
        const q = Number(qtyMap[line.key] || 0);
        return sum + line.price * (q > 0 ? Math.min(q, line.returnable) : 0);
      }, 0),
    [lines, qtyMap]
  );

  const needsLoanChoice = customerLoan > 0 && refundTotal > 0;
  const loanAdjustPreview = refundMode === "loan" ? Math.min(refundTotal, customerLoan) : 0;
  const cashPreview = refundTotal - loanAdjustPreview;

  const openReceipt = (receipt) => {
    setSelectedId(receipt.id);
    setQtyMap({});
    setRefundMode(null);
    setError(null);
  };
  const setQty = (key, value) => {
    setError(null);
    setQtyMap((prev) => ({ ...prev, [key]: value }));
  };
  const setFullReturn = () => {
    const next = {};
    lines.forEach((line) => {
      if (line.returnable > 0) next[line.key] = String(line.returnable);
    });
    setQtyMap(next);
    setError(null);
  };

  const handleProcess = async () => {
    setError(null);
    const returnLines = lines
      .map((line) => ({
        productId: line.productId,
        category: line.category,
        kind: line.kind,
        qty: Number(qtyMap[line.key] || 0)
      }))
      .filter((l) => l.qty > 0);

    if (returnLines.length === 0) {
      setError(t("selectItemsToReturn"));
      return;
    }
    if (needsLoanChoice && !refundMode) {
      setError(t("chooseRefundMethod"));
      return;
    }

    setProcessing(true);
    try {
      const done = await processReturn(selected.id, returnLines, {
        applyToLoan: refundMode === "loan"
      });
      setResult(done);
      setQtyMap({});
      setRefundMode(null);
      showSuccess(t("returnProcessed"));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to process return.";
      setError(message);
      showError(message);
    } finally {
      setProcessing(false);
    }
  };


  return (
    <div className="space-y-5" dir={isRTL ? "rtl" : "ltr"}>
      {/* Header */}
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 bg-amber-100 rounded-xl flex items-center justify-center">
          <Undo2 size={16} className="text-amber-600" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-gray-900">{t("returnsTitle")}</h1>
          <p className="text-sm text-gray-400">{t("returnsSubtitle")}</p>
        </div>
      </div>

      {/* Search + results (full width) */}
      <div className="space-y-3">
        <div className="relative">
          <Search size={16} className={`absolute top-3.5 text-gray-400 ${isRTL ? "right-3.5" : "left-3.5"}`} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("searchReceiptPlaceholder")}
            className={`w-full py-3 border border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none text-sm ${isRTL ? "pr-10 pl-3.5" : "pl-10 pr-3.5"}`}
          />
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-50 overflow-hidden">
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <ReceiptIcon size={36} className="mx-auto mb-2 opacity-30" />
              <p className="text-sm">{t("noReceiptsFound")}</p>
            </div>
          ) : (
            resultsPager.pageItems.map((r) => {
              const badge = statusBadge(r.status);
              return (
                <button
                  key={r.id}
                  onClick={() => openReceipt(r)}
                  className="w-full text-left p-3.5 hover:bg-amber-50/50 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-800 truncate">{r.customerName}</p>
                    <p className="text-xs text-gray-500">
                      {r.billNumber != null ? `#${r.billNumber}` : `#${r.id.slice(0, 8)}`} · {r.date}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-bold text-gray-800 text-sm">PKR {money(r.total)}</p>
                    <span className={`inline-block mt-0.5 text-[10px] px-2 py-0.5 rounded-full border font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
        <Pagination
          page={resultsPager.page}
          totalPages={resultsPager.totalPages}
          from={resultsPager.from}
          to={resultsPager.to}
          total={resultsPager.total}
          onChange={resultsPager.setPage}
          className="bg-white rounded-2xl border border-gray-100 shadow-sm"
        />
      </div>

      {/* Return editor — popup (mobile-friendly bottom sheet) */}
      {selected && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setSelectedId(null)}
        >
          <div
            className="glass-card w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            dir={isRTL ? "rtl" : "ltr"}
          >
            <div className="p-4 border-b border-gray-100 flex items-start justify-between gap-3 flex-shrink-0">
              <div>
                <p className="font-bold text-gray-900">
                  {selected.billNumber != null ? `${t("bill")} #${selected.billNumber}` : `#${selected.id.slice(0, 8)}`}
                </p>
                <p className="text-xs text-gray-500">
                  {selected.customerName} · {selected.date}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={setFullReturn}
                  disabled={selected.status === "fully_returned"}
                  className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 px-3 py-2 rounded-xl"
                >
                  <RotateCcw size={13} /> {t("fullReturn")}
                </button>
                <button onClick={() => setSelectedId(null)} className="p-2 hover:bg-gray-100 rounded-xl">
                  <X size={16} className="text-gray-400" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto flex-1">
              {selected.status === "fully_returned" && (
                <div className="m-4 flex items-center gap-2 bg-red-50 border border-red-100 text-red-600 text-sm rounded-xl px-3 py-2.5">
                  <AlertTriangle size={15} /> {t("allItemsReturned")}
                </div>
              )}

              {/* Lines */}
              <div className="p-4 space-y-2">
                {lines.map((line) => (
                  <div key={line.key} className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-gray-800 truncate">
                        {line.name}
                        <span className="ml-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1 py-0.5">{KIND_LABEL[line.kind] || line.kind}</span>
                        {line.category !== "standard" && (
                          <span className="text-[10px] text-gray-400 uppercase"> ({line.category})</span>
                        )}
                      </p>
                      <p className="text-xs text-gray-500">
                        PKR {money(line.price)} · {t("bought")}: {line.bought} · {t("returned")}: {line.returned}
                      </p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={line.returnable}
                      step="any"
                      disabled={line.returnable <= 0}
                      value={qtyMap[line.key] ?? ""}
                      onChange={(e) => setQty(line.key, e.target.value)}
                      placeholder="0"
                      className="w-20 text-center py-2 border border-gray-200 rounded-lg focus:border-amber-500 focus:outline-none text-sm disabled:bg-gray-100 disabled:text-gray-400"
                      dir="ltr"
                    />
                    <span className="text-xs text-gray-400 w-14 text-right" dir="ltr">
                      / {line.returnable}
                    </span>
                  </div>
                ))}
              </div>

              {/* Refund summary */}
              <div className="p-4 border-t border-gray-100 space-y-3">
                <div className="flex justify-between font-bold text-gray-900">
                  <span>{t("refundTotal")}</span>
                  <span dir="ltr">PKR {money(refundTotal)}</span>
                </div>

                {needsLoanChoice && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">
                      {t("customerHasLoan", { amount: money(customerLoan) })}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => setRefundMode("loan")}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${refundMode === "loan" ? "border-amber-500 bg-amber-50 text-amber-700" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
                      >
                        <CreditCard size={15} /> {t("deductFromLoan")}
                      </button>
                      <button
                        onClick={() => setRefundMode("cash")}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${refundMode === "cash" ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
                      >
                        <Wallet size={15} /> {t("refundCash")}
                      </button>
                    </div>
                    {refundMode === "loan" && (
                      <p className="text-xs text-amber-700">
                        {t("loanWillBecome", { from: money(customerLoan), to: money(customerLoan - loanAdjustPreview) })}
                        {cashPreview > 0 && ` · ${t("cashBack")}: PKR ${money(cashPreview)}`}
                      </p>
                    )}
                  </div>
                )}

                {error && (
                  <div className="flex items-center gap-2 bg-red-50 border border-red-100 text-red-600 text-sm rounded-xl px-3 py-2.5">
                    <AlertTriangle size={15} /> {error}
                  </div>
                )}

                <button
                  onClick={handleProcess}
                  disabled={processing || refundTotal <= 0}
                  className="w-full flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-300 text-white py-3 rounded-xl font-bold transition-colors"
                >
                  <Undo2 size={17} />
                  {processing ? t("processing") : t("processReturn")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Recent returns */}
      {returns.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-100">
            <h2 className="font-bold text-gray-700">{t("returnHistory")}</h2>
          </div>
          <div className="divide-y divide-gray-50">
            {returnsPager.pageItems.map((r) => (
              <div key={r.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-800 truncate">{r.customerName || t("walkIn")}</p>
                  <p className="text-xs text-gray-500">
                    {r.billNumber != null ? `#${r.billNumber}` : `#${r.receiptId.slice(0, 8)}`} · {r.date} · {r.by}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-gray-800 text-sm">PKR {money(r.refundTotal)}</p>
                  {r.loanAdjustment > 0 ? (
                    <p className="text-xs text-amber-600">{t("loanReduced")}: PKR {money(r.loanAdjustment)}</p>
                  ) : (
                    <p className="text-xs text-emerald-600">{t("cashRefunded")}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
          <Pagination
            page={returnsPager.page}
            totalPages={returnsPager.totalPages}
            from={returnsPager.from}
            to={returnsPager.to}
            total={returnsPager.total}
            onChange={returnsPager.setPage}
            className="border-t border-gray-100"
          />
        </div>
      )}

      {/* Result modal */}
      {result && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setResult(null)}>
          <div className="glass-card rounded-3xl w-full max-w-sm p-6 text-center" onClick={(e) => e.stopPropagation()} dir={isRTL ? "rtl" : "ltr"}>
            <div className="w-14 h-14 bg-emerald-50 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 size={28} className="text-emerald-500" />
            </div>
            <h2 className="text-xl font-extrabold text-gray-900 mb-1">{t("returnComplete")}</h2>
            <p className="text-sm text-gray-500 mb-5">
              {result.billNumber != null ? `${t("bill")} #${result.billNumber}` : result.receiptId.slice(0, 8)}
            </p>
            <div className="bg-gray-50 rounded-2xl p-4 space-y-2 text-sm text-left mb-5" dir={isRTL ? "rtl" : "ltr"}>
              <div className="flex justify-between"><span className="text-gray-500">{t("refundTotal")}</span><span className="font-bold" dir="ltr">PKR {money(result.refundTotal)}</span></div>
              {result.loanAdjustment > 0 && (
                <div className="flex justify-between"><span className="text-gray-500">{t("loanReduced")}</span><span className="font-bold text-amber-600" dir="ltr">PKR {money(result.loanAdjustment)}</span></div>
              )}
              {result.cashRefund > 0 && (
                <div className="flex justify-between"><span className="text-gray-500">{t("cashRefunded")}</span><span className="font-bold text-emerald-600" dir="ltr">PKR {money(result.cashRefund)}</span></div>
              )}
              {result.loanAdjustment > 0 && (
                <div className="flex justify-between border-t border-gray-200 pt-2"><span className="text-gray-500">{t("newLoan")}</span><span className="font-bold" dir="ltr">PKR {money(result.newLoan)}</span></div>
              )}
            </div>
            <div className="flex gap-3">
              <button onClick={() => window.print()} className="flex-1 flex items-center justify-center gap-2 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50">
                <Printer size={16} /> {t("print")}
              </button>
              <button onClick={() => setResult(null)} className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold">
                {t("done")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export { ReturnsManager };
