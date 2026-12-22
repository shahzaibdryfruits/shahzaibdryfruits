import { useTranslation } from "react-i18next";
import { ProfitReports } from "./ProfitReports.jsx";
import { useMemo, useState } from "react";
import { useApp, useLiveCollection } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { Download, TrendingUp } from "lucide-react";

function formatDateKey(date) {
 return date.toLocaleDateString("en-CA");
}

// Fill a period skeleton (which always covers a full calendar range, including
// periods with no sales) from the pre-aggregated summary documents.
function applySummaries(points, summaries) {
 const byPeriod = new Map(summaries.map((entry) => [entry.period, entry]));
 points.forEach((point) => {
 point.revenue = byPeriod.get(point.key)?.revenue || 0;
 });
 return points;
}

function RevenueLineChart({ data }) {
 const width = 360;
 const height = 190;
 const padding = 28;
 const maxRevenue = Math.max(...data.map((item) => item.revenue), 1);
 const usableWidth = width - padding * 2;
 const usableHeight = height - padding * 2;
 const points = data.map((item, index) => {
 const x = padding + (data.length === 1 ? usableWidth / 2 : (index / (data.length - 1)) * usableWidth);
 const y = height - padding - (item.revenue / maxRevenue) * usableHeight;
 return { ...item, x, y };
 });
 const path = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
 const areaPath = `${path} L ${points[points.length - 1]?.x || padding} ${height - padding} L ${points[0]?.x || padding} ${height - padding} Z`;

 return (
 <div className="h-64">
 <svg viewBox={`0 0 ${width} ${height}`} className="h-56 w-full overflow-visible" role="img" aria-label="Revenue overview">
 <defs>
 <linearGradient id="reportRevenueGradient" x1="0" y1="0" x2="0" y2="1">
 <stop offset="5%" stopColor="currentColor" stopOpacity="0.18" />
 <stop offset="95%" stopColor="currentColor" stopOpacity="0" />
 </linearGradient>
 </defs>
 {[0, 1, 2, 3].map((line) => {
 const y = padding + line * (usableHeight / 3);
 return <line key={line} x1={padding} y1={y} x2={width - padding} y2={y} stroke="currentColor" className="text-gray-100" strokeWidth="1" />;
 })}
 <g className="text-emerald-600">
 <path d={areaPath} fill="url(#reportRevenueGradient)" />
  <path d={path} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
 </g>
 {points.map((point) => (
 <g key={point.key} className="text-emerald-600">
 <circle cx={point.x} cy={point.y} r="4" fill="currentColor">
 <title>{`${point.period}: PKR ${point.revenue.toLocaleString()}`}</title>
 </circle>
 <text x={point.x} y={height - 7} textAnchor="middle" className="fill-gray-400 text-[10px]">
 {point.period}
 </text>
 </g>
 ))}
 </svg>
 </div>
 );
}

function RevenueBarChart({ data }) {
 const maxRevenue = Math.max(...data.map((item) => item.revenue), 1);

 return (
 <div className="h-56">
 <div className="flex h-48 items-end gap-2 border-b border-gray-100 pb-2">
 {data.map((item) => {
 const height = Math.max(4, Math.round((item.revenue / maxRevenue) * 100));
 return (
 <div key={item.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
 <div className="flex h-full w-full items-end justify-center">
 <div
 className="w-full max-w-10 rounded-t bg-green-600 transition-all duration-500"
 style={{ height: `${height}%` }}
 title={`${item.period}: PKR ${item.revenue.toLocaleString()}`}
 />
 </div>
 <span className="w-full truncate text-center text-[11px] text-gray-400">{item.period}</span>
 </div>
 );
 })}
 </div>
 </div>
 );
}

export function Reports() {
 const { t } = useApp();
 // Reads pre-aggregated period totals rather than the receipts collection.
 // That subscription is capped at limit(500), so once the shop passed 500
 // receipts every figure here silently dropped the oldest sales.
 const salesDaily = useLiveCollection("salesDaily");
 const salesMonthly = useLiveCollection("salesMonthly");
 const salesYearly = useLiveCollection("salesYearly");
 const [tab, setTab] = useState("monthly");
 const [view, setView] = useState("profit");
 const { t: ft } = useTranslation("finance");

 const { dailyData, monthlyData, yearlyData } = useMemo(() => {
 const now = new Date();
 const daily = Array.from({ length: 7 }, (_, index) => {
 const date = new Date(now);
 date.setDate(now.getDate() - (6 - index));
 return {
 period: date.toLocaleDateString("en-US", { weekday: "short" }),
 key: formatDateKey(date),
 revenue: 0,
 };
 });

 const monthly = Array.from({ length: 12 }, (_, index) => {
 const date = new Date(now.getFullYear(), now.getMonth() - (11 - index), 1);
 return {
 period: date.toLocaleString("en-US", { month: "short" }),
 key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
 revenue: 0,
 };
 });

 const yearly = Array.from({ length: 5 }, (_, index) => {
 const year = now.getFullYear() - (4 - index);
 return { period: String(year), key: String(year), revenue: 0 };
 });

 return {
 dailyData: applySummaries(daily, salesDaily),
 monthlyData: applySummaries(monthly, salesMonthly),
 yearlyData: applySummaries(yearly, salesYearly)
 };
 }, [salesDaily, salesMonthly, salesYearly]);

 const currentData = tab === "daily" ? dailyData : tab === "monthly" ? monthlyData : yearlyData;
 const currentTotal = currentData.reduce((sum, item) => sum + item.revenue, 0);
 const avgValue = currentData.length ? Math.round(currentTotal / currentData.length) : 0;
 const peak = currentData.length ? Math.max(...currentData.map((item) => item.revenue)) : 0;
 const tablePager = usePagination(currentData, 12);

 const handleExport = () => {
 const csv = ["Period,Revenue", ...currentData.map((item) => `${item.period},${item.revenue}`)].join("\n");
 const blob = new Blob([csv], { type: "text/csv" });
 const url = URL.createObjectURL(blob);
 const link = document.createElement("a");
 link.href = url;
 link.download = `report_${tab}.csv`;
 link.click();
 URL.revokeObjectURL(url);
 };

 const tabs = [
 { key: "daily", label: t("dailyRevenue") },
 { key: "monthly", label: t("monthlyRevenue") },
 { key: "yearly", label: t("yearlyRevenue") },
 ];

 return (
 <div className="space-y-5">
 <div className="flex gap-2" aria-label={ft("reportType")}>
 {["profit", "revenue"].map((key) => <button key={key} aria-pressed={view === key} onClick={() => setView(key)} className={`px-5 py-2.5 rounded-xl font-semibold text-sm ${view === key ? "bg-emerald-800 text-white" : "bg-white border border-gray-200 text-gray-600"}`}>{ft(key === "profit" ? "profitTitle" : "cashRevenue")}</button>)}
 </div>
 {view === "profit" ? <ProfitReports /> : <>
 <div className="flex items-center justify-between flex-wrap gap-3">
 <h1 className="text-xl sm:text-2xl font-bold text-gray-800">{t("reports")}</h1>
 <button
 onClick={handleExport}
 className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-xl font-semibold transition-colors"
 >
 <Download size={18} />
 {t("export")} CSV
 </button>
 </div>

 <div className="flex gap-2 flex-wrap">
 {tabs.map(({ key, label }) => (
 <button
 key={key}
 onClick={() => setTab(key)}
 className={`px-4 py-2 rounded-xl font-medium text-sm transition-all ${
 tab === key ? "bg-green-600 text-white shadow" : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"
 }`}
 >
 {label}
 </button>
 ))}
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
 <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
 <div className="flex items-center gap-3">
 <div className="w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center">
 <TrendingUp size={20} className="text-green-600" />
 </div>
 <div>
 <p className="text-sm text-gray-500">Total {t("revenue")}</p>
 <p className="text-xl font-bold text-gray-800">PKR {currentTotal.toLocaleString()}</p>
 </div>
 </div>
 </div>
 <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
 <p className="text-sm text-gray-500">Average</p>
 <p className="text-xl font-bold text-gray-800">PKR {avgValue.toLocaleString()}</p>
 </div>
 <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
 <p className="text-sm text-gray-500">Peak</p>
 <p className="text-xl font-bold text-gray-800">PKR {peak.toLocaleString()}</p>
 </div>
 </div>

 <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
 <h2 className="font-bold text-gray-700 mb-4">{t("revenueOverview")}</h2>
 <RevenueLineChart data={currentData} />
 </div>

 <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
 <h2 className="font-bold text-gray-700 mb-4">Revenue by Period</h2>
 <RevenueBarChart data={currentData} />
 </div>

 <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
 <div className="p-4 border-b border-gray-100">
 <h2 className="font-bold text-gray-700">Detailed Report</h2>
 </div>
 <div className="overflow-x-auto">
 <table className="w-full">
 <thead>
 <tr className="bg-gray-50 border-b border-gray-100">
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">Period</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">{t("revenue")}</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">vs Average</th>
 </tr>
 </thead>
 <tbody>
 {tablePager.pageItems.map((item) => {
 const diff = item.revenue - avgValue;
 return (
 <tr key={item.key} className="border-b border-gray-50 hover:bg-gray-50">
 <td className="py-3 px-4 font-medium text-gray-800">{item.period}</td>
 <td className="py-3 px-4 font-bold text-gray-800">PKR {item.revenue.toLocaleString()}</td>
 <td className={`py-3 px-4 font-medium text-sm ${diff >= 0 ? "text-green-600" : "text-red-500"}`}>
 {diff >= 0 ? "+" : ""}PKR {diff.toLocaleString()}
 </td>
 </tr>
 );
 })}
 </tbody>
 </table>
 <Pagination page={tablePager.page} totalPages={tablePager.totalPages} from={tablePager.from} to={tablePager.to} total={tablePager.total} onChange={tablePager.setPage} className="border-t border-gray-100" />
 </div>
 </div>
 </>}
 </div>
 );
}
