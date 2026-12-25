import { useTranslation } from "react-i18next";
import { TrendingUp, AlertTriangle } from "lucide-react";
import { FinanceCard } from "./ProfitReports.jsx";

export function MonthlyProfitPanel({ summary, onOpenReport }) {
  const { t } = useTranslation("finance");
  return <section className="space-y-3" aria-labelledby="monthly-profit-heading">
    <div className="flex items-center justify-between flex-wrap gap-2">
      <div>
        <h2 id="monthly-profit-heading" className="font-bold text-gray-900 flex items-center gap-2"><TrendingUp size={18} className="text-emerald-700" />{t("monthlySalesProfit")}</h2>
        <p className="text-xs text-gray-500 mt-1">{summary.period} · {t("pakistanTime")}</p>
      </div>
      <button type="button" onClick={onOpenReport} className="text-sm font-semibold text-emerald-700 underline underline-offset-4">{t("viewProfitReport")}</button>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
      <FinanceCard label={t("monthlySalesRevenue")} value={summary.netGoodsSales} hint={t("netGoodsHint")} />
      <FinanceCard label={t("costOfGoods")} value={summary.costOfGoods} hint={t("costOfGoodsHint")} />
      <FinanceCard label={summary.incomplete ? t("monthlyRecordedProfit") : t("monthlyGrossProfit")} value={summary.grossProfit} hint={t("profitFormula")} className="ring-1 ring-emerald-200" />
    </div>
    <p className="text-xs text-gray-500">{t("monthlyProfitHelp")}</p>
    {summary.incomplete && <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
      <AlertTriangle size={16} className="shrink-0 mt-0.5" /><div><p className="font-bold">{t("partialProfit")}</p><p className="mt-1">{t("profitMissing", { lines: summary.unvaluedLines, bills: summary.legacyBills, returns: summary.untrackedReturns })}</p></div>
    </div>}
  </section>;
}
