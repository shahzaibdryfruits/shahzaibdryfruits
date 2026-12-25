import { LoanReminderSummary } from "../common/LoanReminders.jsx";
import { useLoanReminders } from "../../hooks/useLoanReminders.js";
import { useNavigate } from "react-router";
import { useEffect, useState } from "react";
import { monthlyFinanceSummary, reportPeriod } from "../../utils/finance.js";
import { MonthlyProfitPanel } from "./MonthlyProfitPanel.jsx";
import { useApp, useLiveCollection } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { DailySalePanel } from "../common/DailySalePanel.jsx";
import {
 AlertTriangle,
 BarChart2,
 Calendar,
 CalendarDays,
 CreditCard,
 Package,
 TrendingUp,
} from "lucide-react";

function StatCard({ title, value, icon: Icon, gradient, sub, onClick }) {
 return (
 <button
 type="button"
 onClick={onClick}
 className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100 flex items-center gap-3 sm:gap-4 hover:shadow-md transition-shadow text-left"
>

 <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center flex-shrink-0 ${gradient}`}>
 <Icon size={22} className="text-white" />
 </div>
 <div className="min-w-0 flex-1">
 <p className="text-gray-500 text-xs sm:text-sm font-medium truncate">{title}</p>
 <p className="text-xl sm:text-2xl font-bold text-gray-800 mt-0.5 tracking-tight tabular-nums truncate">{value}</p>
 {sub && <p className="text-xs text-gray-400 mt-0.5 truncate">{sub}</p>}
 </div>
 </button>
 );
}


function EmptyChart() {
 return (
 <div className="flex h-52 flex-col items-center justify-center text-gray-300">
 <BarChart2 size={48} className="mb-3 opacity-40" />
 <p className="text-sm font-medium text-gray-400">No sales data available yet.</p>
 <p className="text-xs text-gray-300 mt-1">Data will appear once you process your first sale</p>
 </div>
 );
}

function RevenueLineChart({ data }) {
 const width = 320;
 const height = 180;
 const padding = 24;
 const maxRevenue = Math.max(...data.map((item) => item.revenue), 1);
 const usableWidth = width - padding * 2;
 const usableHeight = height - padding * 2;
 const points = data.map((item, index) => {
 const x = padding + (data.length === 1 ? usableWidth / 2 : (index / (data.length - 1)) * usableWidth);
 const y = height - padding - (item.revenue / maxRevenue) * usableHeight;
 return { ...item, x, y };
 });
 const path = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");

 return (
 <div className="h-56">
 <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full overflow-visible" role="img" aria-label="Revenue chart">
 {/* currentColor + a Tailwind class, never a hex: an SVG attribute is
 invisible to the palette in styles/palette.css, so hardcoding here
 would leave the chart on the old colour scheme forever. */}
 {[0, 1, 2, 3].map((line) => {
 const y = padding + line * (usableHeight / 3);
 return <line key={line} x1={padding} y1={y} x2={width - padding} y2={y} stroke="currentColor" className="text-gray-100" strokeWidth="1" />;
 })}
 <path d={path} fill="none" stroke="currentColor" className="text-emerald-600" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
 {points.map((point) => (
 <g key={point.month}>
 <circle cx={point.x} cy={point.y} r="4" fill="currentColor" className="text-emerald-600">
 <title>{`${point.month}: PKR ${point.revenue.toLocaleString()}`}</title>
 </circle>
 <text x={point.x} y={height - 6} textAnchor="middle" className="fill-gray-400 text-[10px]">
 {point.month}
 </text>
 </g>
 ))}
 </svg>
 </div>
 );
}

export function AdminDashboard() {
 const navigate = useNavigate();
 const [now, setNow] = useState(() => new Date());
 useEffect(() => {
 const timer = window.setInterval(() => setNow(new Date()), 30000);
 return () => window.clearInterval(timer);
 }, []);
 const { t, products, customers } = useApp();
 const { reminders } = useLoanReminders(customers);
 // Today + month-to-date come from this month's bills (the DailySalePanel
 // needs per-bill tender detail the period aggregates can't reconstruct for
 // pre-split bills); everything longer-range reads the pre-aggregated period
 // documents instead. Those are both cheaper AND more accurate than the old
 // limit(500) receipt window, which silently truncated "this year" to the last
 // 500 bills.
 const receipts = useLiveCollection("receiptsMonth");
 const salesMonthly = useLiveCollection("salesMonthly");
 const salesYearly = useLiveCollection("salesYearly");


 const outOfStock = products.filter((product) => product.stock === 0).length;
 const lowStock = products.filter((product) => product.stock > 0 && product.stock <= 10).length;
 const activeLoanCustomers = customers.filter((customer) => customer.remainingLoan > 0);
 const loanPager = usePagination(activeLoanCustomers, 9);
 const totalLoan = activeLoanCustomers.reduce((sum, customer) => sum + customer.remainingLoan, 0);

 const today = reportPeriod("today", now).start;
 const thisMonth = today.slice(0, 7);
 const thisYear = today.slice(0, 4);

 const dailyRevenue = receipts
 .filter((receipt) => receipt.date === today)
 .reduce((sum, receipt) => sum + receipt.paid, 0);

 const periodRevenue = (rows, period) =>
 rows.find((row) => row.period === period)?.revenue || 0;

 const monthlyRevenue = periodRevenue(salesMonthly, thisMonth);
 const monthlyFinance = monthlyFinanceSummary(salesMonthly, now);
 const yearlyRevenue = periodRevenue(salesYearly, thisYear);

 const monthlyChartData = Array.from({ length: 6 }, (_, index) => {
 const [year, month] = thisMonth.split("-").map(Number);
 const date = new Date(Date.UTC(year, month - 1 - (5 - index), 1));
 return {
 month: date.toLocaleString("default", { month: "short", timeZone: "UTC" }),
 revenue: periodRevenue(salesMonthly, date.toISOString().slice(0, 7))
 };
 });
 const hasRevenue = monthlyChartData.some((point) => point.revenue > 0) || dailyRevenue > 0;

 const productStats = [
 {
 label: "In Stock",
 count: products.filter((product) => product.stock > 10).length,
 color: "bg-emerald-500",
 pct: products.length ? products.filter((product) => product.stock > 10).length / products.length : 0,
 },
 { label: t("lowStock"), count: lowStock, color: "bg-amber-400", pct: products.length ? lowStock / products.length : 0 },
 { label: t("outOfStock"), count: outOfStock, color: "bg-red-400", pct: products.length ? outOfStock / products.length : 0 },
 ];

 return (
 <div className="space-y-6">
 <div className="flex items-center justify-between">
 <div>
 <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{t("dashboard")}</h1>
 <p className="text-gray-400 text-sm mt-0.5">
 {new Date().toLocaleDateString("en-PK", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
 </p>
 </div>
 </div>

 {/* Today's money sits above the inventory counts: the first question at
 the counter is what came in, and what went out on credit. */}
 <DailySalePanel receipts={receipts} basePath="/admin" />

 <MonthlyProfitPanel summary={monthlyFinance} onOpenReport={() => navigate("/admin/reports")} />

 <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
 <StatCard
 title={t("totalProducts")}
 value={products.length.toString()}
 icon={Package}
 gradient="bg-blue-500"
 onClick={() => navigate("/admin/products")}
 />
 <StatCard
 title={t("outOfStock")}
 value={outOfStock.toString()}
 icon={AlertTriangle}
 gradient={outOfStock > 0 ? "bg-red-500" : "bg-gray-400"}
 sub={lowStock > 0 ? `${lowStock} low stock` : undefined}
 onClick={() => navigate("/admin/inventory")}
 />
 <StatCard
 title={t("dailyRevenue")}
 value={`PKR ${dailyRevenue.toLocaleString()}`}
 icon={TrendingUp}
 gradient="bg-emerald-500"
 onClick={() => navigate("/admin/reports")}
 />
 <StatCard
 title={t("monthlyCollections")}
 value={`PKR ${monthlyRevenue.toLocaleString()}`}
 icon={Calendar}
 gradient="bg-indigo-500"
 onClick={() => navigate("/admin/reports")}
 />
 <StatCard
 title={t("yearlyRevenue")}
 value={`PKR ${yearlyRevenue.toLocaleString()}`}
 icon={CalendarDays}
 gradient="bg-purple-500"
 onClick={() => navigate("/admin/reports")}
 />
 <StatCard
 title={t("totalLoan")}
 value={`PKR ${totalLoan.toLocaleString()}`}
 icon={CreditCard}
 gradient={totalLoan > 0 ? "bg-amber-500" : "bg-gray-400"}
 sub={activeLoanCustomers.length > 0 ? `${activeLoanCustomers.length} customers` : undefined}
 onClick={() => navigate("/admin/loans")}
 />
 </div>


 <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
 <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
 <div className="flex items-center justify-between mb-4">
 <h2 className="font-bold text-gray-800">{t("revenueOverview")}</h2>
 {/* -700 not -600: 12px brand text on the brand tint only reaches 4.3:1
 at the 600 step, under the 4.5:1 AA floor. */}
 {hasRevenue && <span className="text-xs text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full font-medium">6-month view</span>}
 </div>
 {hasRevenue ? <RevenueLineChart data={monthlyChartData} /> : <EmptyChart />}
 </div>

 <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
 <div className="flex items-center justify-between mb-4">
 <h2 className="font-bold text-gray-800">{t("productStatistics")}</h2>
 <span className="text-xs text-gray-500">{products.length} products</span>
 </div>
 <div className="space-y-3">
 {productStats.map(({ label, count, color, pct }) => (
 <div key={label}>
 <div className="flex items-center justify-between mb-1.5">
 <span className="text-sm text-gray-600 font-medium">{label}</span>
 <span className="text-sm font-bold text-gray-800">{count}</span>
 </div>
 <div className="w-full bg-gray-100 rounded-full h-2.5">
 <div className={`h-2.5 rounded-full ${color} transition-all duration-700`} style={{ width: `${Math.round(pct * 100)}%` }} />
 </div>
 </div>
 ))}
 </div>
 </div>
 </div>

 <LoanReminderSummary reminders={reminders} totalAccounts={activeLoanCustomers.length} t={t} onSelect={(group) => navigate(`/admin/loans?reminder=${group}`)} />

 {activeLoanCustomers.length > 0 && (
 <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
 <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
 <h2 className="font-bold text-gray-800">{t("outstanding")}</h2>
 <span className="text-xs bg-red-50 text-red-500 font-medium px-2.5 py-1 rounded-full">{activeLoanCustomers.length} active</span>
 </div>
 <div className="p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
 {loanPager.pageItems.map((customer) => (
 <div key={customer.id} className="bg-gray-50 rounded-xl p-4 border border-gray-100 hover:border-emerald-200 transition-colors flex flex-col gap-2">
 <div className="flex justify-between items-start">
 <div>
 <p className="font-bold text-gray-800 text-base">{customer.name}</p>
 <p className="text-gray-500 text-sm">{customer.phone}</p>
 </div>
 <span className="font-bold text-red-600 bg-red-50 px-2.5 py-1 rounded-lg text-sm">
 PKR {customer.remainingLoan.toLocaleString()}
 </span>
 </div>
 {customer.loanDueDate && (
 <div className="mt-1 pt-3 border-t border-gray-200 flex items-center justify-between">
 <span className="text-xs text-gray-500 uppercase font-semibold">{t("dueDate")}</span>
 <span className="text-sm text-gray-700 font-medium">{customer.loanDueDate}</span>
 </div>
 )}
 </div>
 ))}
 </div>
 <Pagination page={loanPager.page} totalPages={loanPager.totalPages} from={loanPager.from} to={loanPager.to} total={loanPager.total} onChange={loanPager.setPage} className="border-t border-gray-100" />
 </div>
 )}

 {salesYearly.length === 0 && receipts.length === 0 && activeLoanCustomers.length === 0 && (
 <div className="bg-gradient-to-br from-emerald-50 to-teal-50 rounded-2xl border border-emerald-100 p-8 text-center">
 <div className="w-14 h-14 bg-emerald-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
 <TrendingUp size={28} className="text-emerald-500" />
 </div>
 <h3 className="font-bold text-gray-700 mb-1">Ready to start!</h3>
 <p className="text-gray-500 text-sm max-w-xs mx-auto">
 Your dashboard is set up and ready. Process your first sale to see live statistics and revenue data appear here.
 </p>
 </div>
 )}
 </div>
 );
}
