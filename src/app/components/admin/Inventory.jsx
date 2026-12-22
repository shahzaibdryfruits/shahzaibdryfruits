import { useState } from "react";
import { useApp, useLiveCollection } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { Warehouse, AlertTriangle, PackageX, Clock } from "lucide-react";
function Inventory() {
 const { t, products } = useApp();
 const stockHistory = useLiveCollection("stockHistory");
 const [tab, setTab] = useState("current");
 const lowStock = products.filter((p) => p.stock > 0 && p.stock <= 10);
 const outOfStock = products.filter((p) => p.stock === 0);
 const tabList = tab === "current" ? products : tab === "low" ? lowStock : outOfStock;
 const listPager = usePagination(tabList, 12);
 const historyPager = usePagination(stockHistory, 15);
 const tabs = [
 { key: "current", label: t("currentStock"), icon: Warehouse },
 { key: "low", label: t("lowStockAlert"), icon: AlertTriangle, count: lowStock.length },
 { key: "out", label: t("outOfStockItems"), icon: PackageX, count: outOfStock.length },
 { key: "history", label: t("stockHistory"), icon: Clock }
 ];
 const stockBar = (stock, max = 200) => <div className="w-24 bg-gray-100 rounded-full h-2">
 <div
 className={`h-2 rounded-full transition-all ${stock === 0 ? "bg-red-400" : stock <= 10 ? "bg-amber-400" : "bg-green-400"}`}
 style={{ width: `${Math.min(stock / max * 100, 100)}%` }}
 />
 </div>;
 return <div className="space-y-5">
 <h1 className="text-xl sm:text-2xl font-bold text-gray-800">{t("inventory")}</h1>

 {
 /* Summary cards */
 }
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
 <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 text-center">
 <p className="text-2xl sm:text-3xl font-bold text-blue-600">{products.length}</p>
 <p className="text-xs sm:text-sm text-gray-500 mt-1">{t("totalProducts")}</p>
 </div>
 <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 text-center">
 <p className="text-2xl sm:text-3xl font-bold text-green-600">{products.filter((p) => p.stock > 10).length}</p>
 <p className="text-xs sm:text-sm text-gray-500 mt-1">{t("inStock")}</p>
 </div>
 <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 text-center">
 <p className="text-2xl sm:text-3xl font-bold text-amber-500">{lowStock.length}</p>
 <p className="text-xs sm:text-sm text-gray-500 mt-1">{t("lowStock")}</p>
 </div>
 <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 text-center">
 <p className="text-2xl sm:text-3xl font-bold text-red-500">{outOfStock.length}</p>
 <p className="text-xs sm:text-sm text-gray-500 mt-1">{t("outOfStock")}</p>
 </div>
 </div>

 {
 /* Tabs */
 }
 <div className="flex gap-2 flex-wrap">
 {tabs.map(({ key, label, icon: Icon, count }) => <button
 key={key}
 onClick={() => setTab(key)}
 className={`flex items-center gap-2 px-4 py-2 rounded-xl font-medium text-sm transition-all ${tab === key ? "bg-green-600 text-white shadow" : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"}`}
 >
 <Icon size={16} />
 {label}
 {count !== void 0 && count > 0 && <span className={`px-1.5 py-0.5 rounded-full text-xs font-bold ${tab === key ? "bg-white/20 text-white" : "bg-red-100 text-red-600"}`}>
 {count}
 </span>}
 </button>)}
 </div>

 {
 /* Content */
 }
 <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
 {tab === "history" ? <div className="overflow-x-auto">
 <table className="w-full">
 <thead>
 <tr className="bg-gray-50 border-b border-gray-100">
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">{t("productName")}</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">Type</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">{t("quantity")}</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">{t("date")}</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">By</th>
 </tr>
 </thead>
 <tbody>
 {stockHistory.length === 0 ? <tr>
 <td colSpan={5} className="py-12 text-center text-gray-400">
 No stock movement yet.
 </td>
 </tr> : historyPager.pageItems.map((h) => <tr key={h.id} className="border-b border-gray-50 hover:bg-gray-50">
 <td className="py-3 px-4 font-medium text-gray-800">{h.productName}</td>
 <td className="py-3 px-4">
 <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${h.type === "Restock" ? "bg-green-100 text-green-600" : "bg-blue-100 text-blue-600"}`}>
 {h.type}
 </span>
 </td>
 <td className={`py-3 px-4 font-semibold ${h.quantity > 0 ? "text-green-600" : "text-red-500"}`}>
 {h.quantity > 0 ? "+" : ""}{h.quantity}
 </td>
 <td className="py-3 px-4 text-gray-500 text-sm">{h.date}</td>
 <td className="py-3 px-4 text-gray-600">{h.by}</td>
 </tr>)}
 </tbody>
 </table>
 <Pagination page={historyPager.page} totalPages={historyPager.totalPages} from={historyPager.from} to={historyPager.to} total={historyPager.total} onChange={historyPager.setPage} className="border-t border-gray-100" />
 </div> : <div className="overflow-x-auto">
 <table className="w-full">
 <thead>
 <tr className="bg-gray-50 border-b border-gray-100">
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">{t("productName")}</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">{t("standardPrice")}</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">{t("stock")}</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">{t("status")}</th>
 <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600 whitespace-nowrap">Level</th>
 </tr>
 </thead>
 <tbody>
 {tabList.length === 0 ? <tr>
 <td colSpan={5} className="py-12 text-center text-gray-400">
 No products to display.
 </td>
 </tr> : listPager.pageItems.map((p) => <tr key={p.id} className="border-b border-gray-50 hover:bg-gray-50">
 <td className="py-3 px-4 font-medium text-gray-800">{p.name}</td>
 <td className="py-3 px-4 text-gray-700">PKR {p.standardPrice.toLocaleString()}</td>
 <td className="py-3 px-4 font-bold text-gray-800">{p.stock}</td>
 <td className="py-3 px-4">
 {p.stock === 0 ? <span className="px-2 py-0.5 bg-red-100 text-red-600 rounded-full text-xs font-medium">{t("outOfStock")}</span> : p.stock <= 10 ? <span className="px-2 py-0.5 bg-amber-100 text-amber-600 rounded-full text-xs font-medium">{t("lowStock")}</span> : <span className="px-2 py-0.5 bg-green-100 text-green-600 rounded-full text-xs font-medium">{t("inStock")}</span>}
 </td>
 <td className="py-3 px-4">{stockBar(p.stock)}</td>
 </tr>)}
 </tbody>
 </table>
 <Pagination page={listPager.page} totalPages={listPager.totalPages} from={listPager.from} to={listPager.to} total={listPager.total} onChange={listPager.setPage} className="border-t border-gray-100" />
 </div>}
 </div>
 </div>;
}
export {
 Inventory
};
