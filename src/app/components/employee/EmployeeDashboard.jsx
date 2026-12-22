import { useApp, useLiveCollection } from "../../context/AppContext.jsx";
import { DailySalePanel } from "../common/DailySalePanel.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useNavigate } from "react-router";
import { ShoppingCart, Users, Receipt, Package, ArrowRight, Wallet } from "lucide-react";

function EmployeeDashboard() {
 const { t, products, customers } = useApp();
 // This month's bills only. The dashboard asks about today and month-to-date
 // and nothing else, so the full limit(500) history was ~500 Firestore reads
 // per visit to answer a question about one day.
 const receipts = useLiveCollection("receiptsMonth");
 const { profile } = useAuth();
 const navigate = useNavigate();

 const today = new Date().toLocaleDateString("en-PK", {
 weekday: "long",
 year: "numeric",
 month: "long",
 day: "numeric",
 });

 // Scoped to today. This previously summed every receipt the listener held
 // (the last 500), so "Today's Sales" was really "recent sales" and grew all
 // week without ever resetting.
 // toLocaleDateString("en-CA"), not toISOString(): a receipt's `date` is the
 // LOCAL day it was rung up. In PKT (UTC+5) the UTC date is still yesterday
 // until 5am, so an ISO key made "Today's Sales" read 0 every morning.
 const todayKey = new Date().toLocaleDateString("en-CA");
 const todaysReceipts = receipts.filter((r) => r.date === todayKey);
 const todayRevenue = todaysReceipts.reduce((s, r) => s + r.paid, 0);
 const todayBills = todaysReceipts.length;
 const pendingLoans = customers.filter((c) => c.remainingLoan > 0).length;

 const quickActions = [
 {
 label: t("posBilling"),
 description: t("processDescription"),
 icon: ShoppingCart,
 path: "/employee/pos",
 gradient: "from-green-600 to-emerald-500",
 },
 {
 label: t("customerList"),
 description: t("browseCustomers"),
 icon: Users,
 path: "/employee/customers",
 gradient: "from-blue-600 to-blue-500",
 },
 {
 label: t("receipts"),
 description: t("printViewReceipts"),
 icon: Receipt,
 path: "/employee/receipts",
 gradient: "from-purple-600 to-violet-500",
 },
 ];

 const stats = [
 { label: t("todaysSales"), value: `PKR ${todayRevenue.toLocaleString()}`, icon: Wallet, color: "text-green-600", bg: "bg-green-50" },
 { label: t("billsGenerated"), value: todayBills.toString(), icon: Receipt, color: "text-blue-600", bg: "bg-blue-50" },
 { label: t("pendingLoans"), value: pendingLoans.toString(), icon: Users, color: "text-amber-600", bg: "bg-amber-50" },
 { label: t("availableProducts"), value: products.filter((p) => p.stock > 0).length.toString(), icon: Package, color: "text-purple-600", bg: "bg-purple-50" },
 ];

 return (
 <div className="space-y-6">
 {/* Greeting */}
 <div>
 <h1 className="text-xl sm:text-2xl font-bold text-gray-900">
 {t("welcome")}, {profile?.name}
 </h1>
 <p className="text-gray-400 text-sm mt-0.5">{today}</p>
 </div>

 {/* Quick Actions */}
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
 {quickActions.map(({ label, description, icon: Icon, path, gradient }) => (
 <button
 key={path}
 onClick={() => navigate(path)}
 className={`bg-gradient-to-br ${gradient} text-white rounded-2xl p-5 text-left shadow-lg hover:shadow-xl transition-all hover:-translate-y-0.5 active:translate-y-0 group`}
 >
 <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center mb-3">
 <Icon size={22} />
 </div>
 <p className="font-bold text-base">{label}</p>
 <p className="text-white/70 text-xs mt-0.5">{description}</p>
 <div className="flex items-center gap-1 mt-3 text-white/80 text-xs font-medium group-hover:gap-2 transition-all">
 <span>{t("open")}</span>
 <ArrowRight size={13} />
 </div>
 </button>
 ))}
 </div>

 {/* Stats */}
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
 {stats.map(({ label, value, icon: Icon, color, bg }) => (
 <div
 key={label}
 className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 hover:shadow-md transition-shadow"
 >
 <div className={`w-9 h-9 ${bg} rounded-xl flex items-center justify-center mb-3`}>
 <Icon size={18} className={color} />
 </div>
 <p className="text-lg sm:text-2xl font-bold text-gray-800 tracking-tight tabular-nums truncate">{value}</p>
 <p className="text-xs text-gray-400 mt-0.5 font-medium truncate">{label}</p>
 </div>
 ))}
 </div>

 {/* Today's money, split by cash / online / loan, each tile opening the
 bills behind it. */}
 <DailySalePanel receipts={receipts} basePath="/employee" />

 {/* Nothing sold yet today — the panel above is all zeros, so offer the
 way to start instead of repeating them. */}
 {todayRevenue === 0 && (
 <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 text-center">
 <div className="w-12 h-12 bg-green-50 rounded-2xl flex items-center justify-center mx-auto mb-3">
 <ShoppingCart size={24} className="text-green-500" />
 </div>
 <p className="font-semibold text-gray-700">{t("noSalesToday")}</p>
 <p className="text-sm text-gray-400 mt-1">{t("startFirstSale")}</p>
 <button
 onClick={() => navigate("/employee/pos")}
 className="mt-4 bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-xl font-semibold text-sm transition-colors inline-flex items-center gap-2"
 >
 <ShoppingCart size={16} />
 {t("openPOS")}
 </button>
 </div>
 )}

 {/* Low Stock Alerts */}
 {products.filter((p) => p.stock <= 5).length > 0 && (
 <div className="bg-amber-50 border border-amber-100 rounded-2xl p-5">
 <div className="flex items-center gap-2 mb-3">
 <Package size={18} className="text-amber-600" />
 <h2 className="font-bold text-amber-700 text-sm">{t("lowStockAlert")}</h2>
 </div>
 <div className="flex flex-wrap gap-2">
 {products
 .filter((p) => p.stock <= 5)
 .map((p) => (
 <span
 key={p.id}
 className={`px-3 py-1.5 rounded-xl text-xs font-medium ${
 p.stock === 0
 ? "bg-red-100 text-red-600"
 : "bg-amber-100 text-amber-700"
 }`}
 >
 {p.name.split(" (")[0]}: {p.stock === 0 ? t("outOfStock") : `${p.stock} ${t("inStock")}`}
 </span>
 ))}
 </div>
 </div>
 )}
 </div>
 );
}

export { EmployeeDashboard };