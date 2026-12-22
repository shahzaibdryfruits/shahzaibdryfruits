import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, TrendingUp, Info, AlertTriangle } from "lucide-react";
import { useLiveCollection } from "../../context/AppContext.jsx";
import { FINANCE_FIELDS, money, reportPeriod } from "../../utils/finance.js";

export function FinanceCard({ label, value, hint, primary = false, className = "" }) {
  return <div className={`rounded-2xl border p-4 sm:p-5 ${className} ${primary ? "bg-emerald-800 border-emerald-800 text-white" : "bg-white border-gray-100"}`}>
    <p className={`text-xs font-semibold ${primary ? "text-emerald-100" : "text-gray-500"}`}>{label}</p>
    <p className={`mt-2 text-2xl font-bold tabular-nums break-words ${primary ? "text-white" : "text-gray-900"}`}><span className="text-xs font-medium opacity-60">PKR </span>{money(value).toLocaleString(undefined, { maximumFractionDigits: 2 })}</p>
    {hint && <p className={`mt-2 text-xs ${primary ? "text-emerald-100" : "text-gray-500"}`}>{hint}</p>}
  </div>;
}

export function ProfitReports() {
  const { t } = useTranslation("finance");
  const daily = useLiveCollection("salesDaily");
  const monthly = useLiveCollection("salesMonthly");
  const [period, setPeriod] = useState("month");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(timer); }, []);
  const range = reportPeriod(period, now);
  const rows = useMemo(() => {
    const byKey = new Map((range.daily ? daily : monthly).map((row) => [row.period, row]));
    return range.keys.map((key) => ({ period: key, ...byKey.get(key) }));
  }, [daily, monthly, range.keys.join(","), range.daily]);
  const totals = rows.reduce((sum, row) => {
    [...FINANCE_FIELDS, "billCount"].forEach((key) => { sum[key] = money((sum[key] || 0) + (row[key] || 0)); });
    return sum;
  }, {});
  const legacy = Math.max(0, totals.billCount - totals.trackedBillCount);
  const incomplete = totals.unvaluedLines > 0 || legacy > 0 || totals.untrackedReturns > 0;
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.grossProfit || 0)));
  const amount = (value) => `PKR ${money(value).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const exportCsv = () => {
    const csv = ["Period,Net merchandise sales,Known purchase cost,Recorded gross profit,Sales without cost,Lines without cost,Legacy bills,Legacy returns", ...rows.map((r) => [r.period, r.netGoodsSales || 0, r.costOfGoods || 0, r.grossProfit || 0, r.unvaluedSales || 0, r.unvaluedLines || 0, Math.max(0, (r.billCount || 0) - (r.trackedBillCount || 0)), r.untrackedReturns || 0].join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `profit_${range.start}_${range.end}.csv`; link.click(); URL.revokeObjectURL(url);
  };
  return <div className="space-y-5">
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div><h1 className="font-bold text-xl text-gray-900 flex items-center gap-2"><TrendingUp size={20} className="text-emerald-600" />{t("profitTitle")}</h1><p className="text-xs text-gray-500 mt-1">{range.start} — {range.end} · {t("pakistanTime")}</p></div>
      <button onClick={exportCsv} className="inline-flex items-center gap-2 px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-white font-semibold"><Download size={16} />{t("exportCsv")}</button>
    </div>
    <div className="flex flex-wrap gap-2" aria-label={t("reportPeriod")}>
      {["today", "month", "sixMonths", "year"].map((key) => <button key={key} aria-pressed={period === key} onClick={() => setPeriod(key)} className={`px-4 py-2.5 text-sm rounded-xl font-semibold ${period === key ? "bg-emerald-600 text-white" : "bg-white border border-gray-200 text-gray-600"}`}>{t(key)}</button>)}
    </div>
    {incomplete && <div role="status" className="flex gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900"><AlertTriangle size={18} className="shrink-0 mt-0.5" /><div><p className="font-semibold">{t("partialProfit")}</p><p className="mt-1">{t("profitMissing", { lines: totals.unvaluedLines, bills: legacy, returns: totals.untrackedReturns })}</p>{totals.unvaluedLines > 0 && <p className="mt-2 font-semibold">{t("unvaluedAmount", { amount: amount(totals.unvaluedSales) })}</p>}</div></div>}
    <div className="grid sm:grid-cols-3 gap-4">
      <FinanceCard label={t("netGoodsSales")} value={totals.netGoodsSales} hint={t("netGoodsHint")} />
      <FinanceCard label={t("costOfGoods")} value={totals.costOfGoods} hint={t("costOfGoodsHint")} />
      <FinanceCard label={incomplete ? t("recordedProfit") : t("grossProfit")} value={totals.grossProfit} hint={t("profitFormula")} primary />
    </div>
    <div className="flex gap-2.5 text-xs text-gray-500 leading-relaxed"><Info size={16} className="shrink-0" /><p>{t("profitExplanation")}</p></div>
    <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
      <div className="p-5 border-b border-gray-100"><h3 className="font-bold text-gray-800">{t("profitBreakdown")}</h3></div>
      <div className="overflow-x-auto"><table className="w-full text-sm whitespace-nowrap">
        <thead className="bg-gray-50 text-gray-500"><tr>{["period", "netGoodsSales", "costOfGoods", "grossProfit", "coverage"].map((key) => <th key={key} className="text-start p-4 font-semibold">{t(key)}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.period} className="border-t border-gray-100">
          <td className="p-4 font-medium text-gray-700">{row.period}</td><td className="p-4 tabular-nums">{amount(row.netGoodsSales)}</td><td className="p-4 tabular-nums">{amount(row.costOfGoods)}</td>
          <td className={`p-4 font-bold tabular-nums ${(row.grossProfit || 0) < 0 ? "text-red-600" : "text-emerald-700"}`}><div>{amount(row.grossProfit)}</div><div className={`h-1 mt-1 rounded ${(row.grossProfit || 0) < 0 ? "bg-red-200" : "bg-emerald-200"}`} style={{ width: `${Math.max(0, Math.abs(row.grossProfit || 0) / max * 100)}%` }} /></td>
          <td className="p-4 text-xs text-gray-500">{row.unvaluedLines > 0 || (row.billCount || 0) > (row.trackedBillCount || 0) || row.untrackedReturns > 0 ? <span className="text-amber-700">{t("partial")}</span> : row.trackedBillCount || row.netGoodsSales ? t("recorded") : t("noSales")}</td>
        </tr>)}</tbody>
      </table></div>
    </div>
  </div>;
}
