import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Search, Wallet, Moon, Pencil, X, AlertTriangle, Loader2 } from "lucide-react";
import { doc, updateDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../../firebase.js";
import { useApp } from "../../context/AppContext.jsx";
import { actualCost, inventoryValuation, money, zakatEstimate } from "../../utils/finance.js";
import { Pagination, usePagination } from "../common/Pagination.jsx";
import { FinanceCard } from "./ProfitReports.jsx";

const numberStyle = "w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-200";

export function ActualCostModal({ product, onClose, onSaved }) {
  const { t } = useTranslation("finance");
  const [unit, setUnit] = useState(product.actualPrice ?? "");
  const [bulk, setBulk] = useState(product.actualCottonPrice ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = document.getElementById("actual-cost-dialog");
    const first = dialog?.querySelector("input"); first?.focus();
    const onKey = (e) => {
      if (e.key === "Escape" && !saving) onClose();
      if (e.key !== "Tab") return;
      const nodes = [...dialog.querySelectorAll('button:not(:disabled), input')];
      const edge = e.shiftKey ? nodes[0] : nodes.at(-1);
      if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? nodes.at(-1) : nodes[0])?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [onClose, saving]);
  const save = async (event) => {
    event.preventDefault();
    if ([unit, bulk].some((v) => String(v).trim() !== "" && actualCost(v) === null)) { setError(t("invalidAmount")); return; }
    setSaving(true); setError("");
    try {
      await updateDoc(doc(db, "products", product.id), { actualPrice: actualCost(unit), actualCottonPrice: actualCost(bulk), updatedAt: serverTimestamp() });
      onSaved?.(); onClose();
    } catch { setError(t("saveError")); } finally { setSaving(false); }
  };
  return <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
    <form id="actual-cost-dialog" role="dialog" aria-modal="true" aria-labelledby="actual-cost-title" onSubmit={save} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-4 shadow-xl">
      <div className="flex items-center justify-between gap-3"><h2 id="actual-cost-title" className="font-bold text-gray-900">{t("editCosts")}</h2><button type="button" aria-label={t("close")} disabled={saving} onClick={onClose} className="p-2 rounded-xl hover:bg-gray-100"><X size={18} /></button></div>
      <p className="text-sm text-gray-500">{product.name}</p>
      {[["unit-actual-cost", product.unit || "Piece", unit, setUnit], ["bulk-actual-cost", product.subUnit || "Cotton", bulk, setBulk]].map(([id, label, value, setter]) => <label key={id} htmlFor={id} className="block text-xs font-semibold text-gray-600">{t("actualRate")} · PKR / {label}<input id={id} type="number" min="0" step="any" value={value} onChange={(e) => setter(e.target.value)} placeholder={t("costPlaceholder")} className={`${numberStyle} mt-2`} /></label>)}
      <p className="text-xs text-gray-500">{t("currentCostHelp")}</p>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button disabled={saving} className="w-full flex justify-center gap-2 rounded-xl bg-emerald-600 text-white py-3 font-semibold text-sm disabled:opacity-60">{saving && <Loader2 size={16} className="animate-spin" />}{saving ? t("saving") : t("saveCosts")}</button>
    </form>
  </div>;
}

function ZakatCalculator({ valuation, tier, setTier }) {
  const { t } = useTranslation("finance");
  const [basis, setBasis] = useState("market");
  const [fields, setFields] = useState({ cash: "", receivables: "", otherAssets: "", liabilities: "", nisab: "" });
  const [lunarYear, setLunarYear] = useState(false);
  const stockValue = basis === "market" ? valuation.marketValue : valuation.costValue;
  const missing = basis === "market" ? valuation.missingMarketPrices : valuation.missingCosts;
  const invalid = Object.values(fields).some((v) => String(v).trim() !== "" && actualCost(v) === null);
  const result = zakatEstimate({ ...fields, stockValue, lunarYearComplete: lunarYear });
  const ready = result.ready && !invalid && missing === 0;
  return <section className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
    <div className="p-5 border-b border-gray-100 flex items-center gap-3"><span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700"><Moon size={20} /></span><div><h2 className="font-bold text-gray-900">{t("zakatTitle")}</h2><p className="text-xs text-gray-500 mt-1">{t("zakatIntro")}</p></div></div>
    <div className="grid lg:grid-cols-2 gap-6 p-5">
      <div className="space-y-4">
        <label className="block text-xs font-semibold text-gray-600">{t("valuationBasis")}<select value={basis} onChange={(e) => setBasis(e.target.value)} className={`${numberStyle} mt-2`}><option value="market">{t("marketRecommended")}</option><option value="cost">{t("costEstimateOnly")}</option></select></label>
        {basis === "market" && <label className="block text-xs font-semibold text-gray-600">{t("marketTier")}<select value={tier} onChange={(e) => setTier(e.target.value)} className={`${numberStyle} mt-2`}>{["standard", "premium", "gold"].map((key) => <option key={key} value={key}>{t(key)}</option>)}</select></label>}
        <div className="rounded-xl bg-gray-50 px-4 py-3 flex justify-between gap-3 text-sm"><span className="text-gray-500">{t("stockIncluded")}</span><strong className="tabular-nums">PKR {stockValue.toLocaleString()}</strong></div>
        <div className="grid sm:grid-cols-2 gap-4">{["cash", "receivables", "otherAssets", "liabilities", "nisab"].map((key) => <label key={key} className={`block text-xs font-semibold text-gray-600 ${key === "nisab" ? "sm:col-span-2" : ""}`}>{t(key)} · PKR<input type="number" min="0" step="any" value={fields[key]} onChange={(e) => setFields((old) => ({ ...old, [key]: e.target.value }))} placeholder={key === "nisab" ? t("nisabPlaceholder") : "0"} className={`${numberStyle} mt-2`} /></label>)}</div>
        <p className="text-xs text-gray-500">{t("nisabHelp")}</p>
        <label className="flex items-start gap-3 text-sm text-gray-700 leading-relaxed cursor-pointer"><input type="checkbox" checked={lunarYear} onChange={(e) => setLunarYear(e.target.checked)} className="mt-1 accent-emerald-600" />{t("lunarYearCheck")}</label>
      </div>
      <div className="space-y-4">
        <FinanceCard label={t("netZakatAssets")} value={result.netAssets} hint={t("zakatAssetsFormula")} />
        <div aria-live="polite" className="bg-emerald-800 text-white rounded-2xl p-6">
          <p className="text-sm text-emerald-100">{basis === "cost" ? t("costZakatEstimate") : t("zakatEstimate")}</p>
          <p className="mt-3 text-3xl font-bold tabular-nums">{ready ? `PKR ${result.zakat.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "—"}</p>
          <p className="mt-3 text-xs text-emerald-100 leading-relaxed">{invalid ? t("invalidAmount") : missing ? t("zakatMissing", { count: missing }) : !result.ready ? t("zakatPending") : !result.eligible ? t("belowNisab") : t("zakatRateHelp")}</p>
        </div>
        <p className="text-xs text-gray-500 leading-relaxed">{basis === "cost" ? t("costBasisWarning") : t("marketBasisHelp")}</p>
        <a href="https://islamic-relief.org/zakat-faq/" target="_blank" rel="noreferrer" className="inline-block text-xs text-emerald-700 underline underline-offset-2">{t("zakatSource")}</a>
      </div>
    </div>
  </section>;
}

export function StockWealth() {
  const { products, isLoading } = useApp();
  const { t } = useTranslation("finance");
  const [tab, setTab] = useState("stock");
  const [search, setSearch] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [tier, setTier] = useState("standard");
  const [editing, setEditing] = useState(null);
  const [saved, setSaved] = useState(false);
  const valuation = useMemo(() => inventoryValuation(products, tier), [products, tier]);
  const filtered = valuation.rows.filter((row) => (!missingOnly || row.cost === null) && `${row.product.name} ${row.product.category} ${row.unit}`.toLowerCase().includes(search.toLowerCase()));
  const pager = usePagination(filtered, 12);
  const value = (n) => n === null ? t("missingCost") : `PKR ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const exportCsv = () => {
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""').replace(/^[=+@-]/, "'$&")}"`;
    const csv = ["Product,Stock kind,Unit,Quantity,Actual rate,Stock value at cost", ...valuation.rows.map((r) => [r.product.name, r.kind, r.unit, r.qty, r.cost, r.costValue].map(cell).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "stock_value_at_cost.csv"; link.click(); URL.revokeObjectURL(url);
  };
  return <div className="space-y-5">
    <div className="flex items-center gap-3"><span className="bg-emerald-100 text-emerald-700 p-3 rounded-2xl"><Wallet size={24} /></span><div><h1 className="text-xl sm:text-2xl font-bold text-gray-900">{t("stockWealth")}</h1><p className="text-sm text-gray-500 mt-1">{t("wealthIntro")}</p></div></div>
    {isLoading && <p role="status" className="text-sm text-gray-500">{t("loading")}</p>}
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
      <FinanceCard label={valuation.missingCosts ? t("knownStockValue") : t("totalStockValue")} value={valuation.costValue} hint={t("stockValueFormula")} primary className="col-span-2 sm:col-span-1" />
      <FinanceCard label={t("unitStockValue")} value={valuation.rows.filter((r) => r.kind === "piece").reduce((sum, r) => sum + (r.costValue || 0), 0)} hint={t("unitStockHint")} />
      <FinanceCard label={t("bulkStockValue")} value={valuation.rows.filter((r) => r.kind === "cotton").reduce((sum, r) => sum + (r.costValue || 0), 0)} hint={t("bulkStockHint")} />
    </div>
    {valuation.missingCosts > 0 && <div role="status" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle size={18} className="shrink-0 mt-0.5" /><div><p>{t("stockMissing", { count: valuation.missingCosts })}</p><button onClick={() => { setTab("stock"); setMissingOnly(true); }} className="mt-2 font-semibold underline underline-offset-2">{t("reviewMissing")}</button></div></div>}
    <div className="flex gap-2" role="tablist" aria-label={t("stockWealth")}>{["stock", "zakat"].map((key) => <button key={key} id={`wealth-${key}-tab`} role="tab" aria-selected={tab === key} aria-controls={`wealth-${key}-panel`} onClick={() => setTab(key)} className={`px-5 py-2.5 rounded-xl text-sm font-semibold ${tab === key ? "bg-emerald-600 text-white" : "bg-white border border-gray-200 text-gray-600"}`}>{t(key === "stock" ? "stockBreakdown" : "zakatTitle")}</button>)}</div>
    <div role="tabpanel" id="wealth-stock-panel" aria-labelledby="wealth-stock-tab" hidden={tab !== "stock"}>
    <section className="rounded-2xl bg-white border border-gray-100 overflow-hidden">
      <div className="p-4 flex items-center gap-3 flex-wrap border-b border-gray-100">
        <label className="relative flex-1 basis-full sm:basis-auto min-w-[180px]"><Search size={16} className="absolute start-3 top-3 text-gray-400" /><input aria-label={t("searchStock")} placeholder={t("searchStock")} value={search} onChange={(e) => setSearch(e.target.value)} className={`${numberStyle} ps-9`} /></label>
        <label className="text-xs flex items-center gap-2 text-gray-600"><input type="checkbox" checked={missingOnly} onChange={(e) => setMissingOnly(e.target.checked)} className="accent-emerald-600" />{t("missingOnly")}</label>
        <button onClick={exportCsv} className="inline-flex items-center gap-2 py-2.5 px-3 rounded-xl bg-gray-50 text-gray-700 text-xs font-semibold"><Download size={16} />{t("exportAllStock")}</button>
      </div>
      {saved && <p role="status" className="px-4 pt-3 text-sm text-emerald-700">{t("costsSaved")}</p>}
      <div className="sm:hidden divide-y divide-gray-100">
        {pager.pageItems.map((r) => <article key={r.id} className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-sm font-bold text-gray-900 break-words">{r.product.name}</h3><p className="text-xs text-gray-500 mt-1">{t(r.kind === "cotton" ? "bulkStock" : "unitStock")} · {r.unit}</p></div><button aria-label={`${t("editCosts")}: ${r.product.name} · ${r.unit}`} onClick={() => { setSaved(false); setEditing(r.product); }} className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 shrink-0"><Pencil size={16} /></button></div>
          <div className="grid grid-cols-2 gap-3 text-xs"><div><p className="text-gray-400">{t("quantity")}</p><p className="font-semibold text-gray-700 mt-1">{r.qty.toLocaleString(undefined, { maximumFractionDigits: 3 })} {r.unit}</p></div><div><p className="text-gray-400">{t("actualRate")}</p><p className={`font-semibold mt-1 ${r.cost === null ? "text-amber-700" : "text-gray-700"}`}>{value(r.cost)}</p></div></div>
          <div className="flex justify-between gap-3 pt-2 border-t border-gray-50 text-sm"><span className="text-gray-500">{t("costValue")}</span><strong className="tabular-nums text-gray-900">{value(r.costValue)}</strong></div>
        </article>)}
        {filtered.length === 0 && <p className="p-8 text-center text-sm text-gray-400">{t(valuation.rows.length ? "noMatchingStock" : "noStock")}</p>}
      </div>
      <div className="hidden sm:block overflow-x-auto"><table className="w-full text-sm whitespace-nowrap"><thead className="bg-gray-50 text-gray-500"><tr>{["product", "stockKind", "quantity", "actualRate", "costValue", "actions"].map((key) => <th key={key} className="text-start p-4 font-semibold">{t(key)}</th>)}</tr></thead>
        <tbody>{pager.pageItems.map((r) => <tr key={r.id} className="border-t border-gray-100"><td className="p-4 font-semibold text-gray-900">{r.product.name}<span className="block text-xs font-normal text-gray-400 mt-1">{r.product.category}</span></td><td className="p-4 text-gray-500">{t(r.kind === "cotton" ? "bulkStock" : "unitStock")} · {r.unit}</td><td className="p-4 tabular-nums">{r.qty.toLocaleString(undefined, { maximumFractionDigits: 3 })}</td><td className={`p-4 tabular-nums ${r.cost === null ? "text-amber-700" : "text-gray-600"}`}>{value(r.cost)}</td><td className="p-4 font-bold text-gray-900 tabular-nums">{value(r.costValue)}</td><td className="p-4"><button aria-label={`${t("editCosts")}: ${r.product.name} · ${r.unit}`} onClick={() => { setSaved(false); setEditing(r.product); }} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 text-emerald-700 px-3 py-2 text-xs font-semibold"><Pencil size={13} />{t("editCosts")}</button></td></tr>)}
          {filtered.length === 0 && <tr><td colSpan={6} className="p-10 text-center text-gray-400">{t(valuation.rows.length ? "noMatchingStock" : "noStock")}</td></tr>}
        </tbody></table></div>
      <Pagination page={pager.page} totalPages={pager.totalPages} from={pager.from} to={pager.to} total={pager.total} onChange={pager.setPage} className="border-t border-gray-100" />
      <p className="text-xs text-gray-500 leading-relaxed p-4 bg-gray-50 border-t border-gray-100">{t("valuationHelp")}</p>
    </section>
    </div>
    <div role="tabpanel" id="wealth-zakat-panel" aria-labelledby="wealth-zakat-tab" hidden={tab !== "zakat"}><ZakatCalculator valuation={valuation} tier={tier} setTier={setTier} /></div>
    {editing && <ActualCostModal product={editing} onClose={() => setEditing(null)} onSaved={() => setSaved(true)} />}
  </div>;
}
