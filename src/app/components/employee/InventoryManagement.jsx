import { useState } from "react";
import { useApp } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { db } from "../../firebase";
import {
 collection,
 addDoc,
 serverTimestamp
} from "firebase/firestore";

import {
 Plus,
 Package,
 Search,
 RefreshCcw,
 X
} from "lucide-react";

const emptyProduct = {
 name: "",
 category: "General",
 standardPrice: "",
 premiumPrice: "",
 goldPrice: "",
 stock: ""
};

export default function InventoryManagement() {
 const {
 t,
 products,
 addProduct,
 updateProduct,
 showSuccess,
 showError
 } = useApp();

 const [activeTab, setActiveTab] = useState("Products");

 const [query, setQuery] = useState("");

 const [showAddModal, setShowAddModal] = useState(false);

 const [showRestockModal, setShowRestockModal] =
 useState(false);

 const [selectedProduct, setSelectedProduct] =
 useState(null);

 const [restockQty, setRestockQty] = useState("");

 const [form, setForm] = useState(emptyProduct);

 const filteredProducts = products.filter((p) =>
 p.name.toLowerCase().includes(query.toLowerCase())
 );
 const pager = usePagination(filteredProducts, 12);

 // ------------------------------
 // ADD PRODUCT
 // ------------------------------
 const handleAddProduct = async () => {
 try {
 const productData = {
 name: form.name,
 category: form.category,
 standardPrice: Number(form.standardPrice),
 premiumPrice: Number(form.premiumPrice),
 goldPrice: Number(form.goldPrice),
 stock: Number(form.stock)
 };

 await addProduct(productData);

 await addDoc(
 collection(db, "inventoryLogs"),
 {
 action: "Add Product",
 product: form.name,
 quantity: Number(form.stock),
 createdAt: serverTimestamp()
 }
 );

 showSuccess("Product Added");

 setShowAddModal(false);

 setForm(emptyProduct);
 } catch (error) {
 showError(error.message);
 }
 };

 // ------------------------------
 // RESTOCK
 // ------------------------------
 const handleRestock = async () => {
 try {
 const newStock =
 Number(selectedProduct.stock) +
 Number(restockQty);

 await updateProduct(selectedProduct.id, {
 stock: newStock
 });

 await addDoc(
 collection(db, "inventoryLogs"),
 {
 action: "Restock",
 product: selectedProduct.name,
 previousStock: selectedProduct.stock,
 newStock,
 addedQuantity: Number(restockQty),
 createdAt: serverTimestamp()
 }
 );

 showSuccess("Product Restocked");

 setShowRestockModal(false);

 setRestockQty("");
 } catch (error) {
 showError(error.message);
 }
 };

 return (
 <div className="space-y-5">

 {/* Header */}

 <div className="flex justify-between items-center">
 <div>
 <h1 className="text-xl sm:text-2xl font-bold">
 {t("inventoryManagement")}
 </h1>

 <p className="text-gray-500">
 {t("totalProducts")}: {products.length}
 </p>
 </div>

 <button
 onClick={() => setShowAddModal(true)}
 className="bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white px-4 py-2 rounded-2xl flex items-center gap-2 shadow-lg shadow-emerald-200 transition-all font-bold cursor-pointer"
>
 <Plus size={18} />
 {t("addProduct")}
</button>
 </div>

 {/* Search */}

 <div className="relative max-w-sm">
 <Search
 size={16}
 className="absolute left-3 top-3 text-gray-400"
 />

 <input
 type="text"
 placeholder={t("searchProduct")}
 value={query}
 onChange={(e) =>
 setQuery(e.target.value)
 }
 className="w-full border rounded-xl pl-10 py-2"
 />
 </div>

 {/* Product Table */}

 <div className="bg-white rounded-2xl shadow border overflow-hidden">
 <div className="overflow-x-auto">

 <table className="w-full">

 <thead className="bg-gray-50">
 <tr>
 <th className="p-3 text-left">{t("productName")}</th>
 <th className="p-3 text-left">{t("category")}</th>
 <th className="p-3 text-left">
 {t("standard")}
 </th>
 <th className="p-3 text-left">
 {t("premium")}
 </th>
 <th className="p-3 text-left">
 {t("gold")}
 </th>
 <th className="p-3 text-left">
 {t("stock")}
 </th>
 <th className="p-3 text-center">
 {t("actions")}
 </th>
 </tr>
 </thead>

 <tbody>
 {filteredProducts.length === 0 ? (
 <tr>
 <td
 colSpan={7}
 className="text-center py-12"
 >
 <Package
 size={40}
 className="mx-auto text-gray-300"
 />

 <p>{t("noProducts")}</p>
 </td>
 </tr>
 ) : (
 pager.pageItems.map((product) => (
 <tr
 key={product.id}
 className="border-t hover:bg-gray-50 transition"
>
 <td className="p-3 font-medium">{product.name}</td>

 <td className="p-3">
 <span className="px-2 py-1 text-xs rounded-full bg-gray-100">
 {product.category}
 </span>
 </td>

 <td className="p-3 text-green-600 font-semibold">
 PKR {product.standardPrice}
 </td>

 <td className="p-3 text-blue-600 font-semibold">
 PKR {product.premiumPrice}
 </td>

 <td className="p-3 text-yellow-600 font-semibold">
 PKR {product.goldPrice}
 </td>

 <td className="p-3">
 <span
 className={`px-3 py-1 rounded-full text-xs font-bold ${
 product.stock > 10
 ? "bg-green-100 text-green-700"
 : product.stock > 0
 ? "bg-yellow-100 text-yellow-700"
 : "bg-red-100 text-red-700"
 }`}
 >
 {product.stock}
 </span>
 </td>

 <td className="p-3 text-center">
 <button
 onClick={() => {
 setSelectedProduct(product);
 setShowRestockModal(true);
 }}
 className="bg-gradient-to-r from-green-600 to-emerald-600 text-white px-3 py-2 rounded-lg flex items-center gap-2 mx-auto hover:scale-105 transition"
>
 <RefreshCcw size={15} />
 {t("restockProduct")}
</button>
 </td>
</tr>
 ))
 )}
 </tbody>

 </table>
 <Pagination
 page={pager.page}
 totalPages={pager.totalPages}
 from={pager.from}
 to={pager.to}
 total={pager.total}
 onChange={pager.setPage}
 className="border-t"
 />
 </div>
 </div>

 {/* Add Product Modal */}

 {showAddModal && (
 <div className="fixed inset-0 bg-black/50 flex justify-center items-center">

 <div className="bg-white p-6 rounded-3xl w-full max-w-md">

 <div className="flex justify-between mb-4">
 <h2 className="font-bold text-lg">
 {t("addProduct")}
 </h2>

 <button
 onClick={() =>
 setShowAddModal(false)
 }
 >
 <X />
 </button>
 </div>

 <div className="space-y-3">

 <input
 placeholder={t("productName")}
 className="w-full border rounded-xl p-3"
 value={form.name}
 onChange={(e) =>
 setForm({
 ...form,
 name: e.target.value
 })
 }
 />

 <input
 placeholder={t("category")}
 className="w-full border rounded-xl p-3"
 value={form.category}
 onChange={(e) =>
 setForm({
 ...form,
 category: e.target.value
 })
 }
 />

 <input
 placeholder={t("standardPrice")}
 type="number"
 className="w-full border rounded-xl p-3"
 value={form.standardPrice}
 onChange={(e) =>
 setForm({
 ...form,
 standardPrice: e.target.value
 })
 }
 />

 <input
 placeholder={t("premiumPrice")}
 type="number"
 className="w-full border rounded-xl p-3"
 value={form.premiumPrice}
 onChange={(e) =>
 setForm({
 ...form,
 premiumPrice: e.target.value
 })
 }
 />

 <input
 placeholder={t("goldPrice")}
 type="number"
 className="w-full border rounded-xl p-3"
 value={form.goldPrice}
 onChange={(e) =>
 setForm({
 ...form,
 goldPrice: e.target.value
 })
 }
 />

 <input
 placeholder={t("stock")}
 type="number"
 className="w-full border rounded-xl p-3"
 value={form.stock}
 onChange={(e) =>
 setForm({
 ...form,
 stock: e.target.value
 })
 }
 />

 <button
 onClick={handleAddProduct}
 className="w-full bg-green-600 text-white py-3 rounded-xl"
 >
 {t("save")}
 </button>

 </div>
 </div>
 </div>
 )}

 {/* Restock Modal */}

 {showRestockModal && selectedProduct && (
 <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
 
 <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl p-6 relative animate-fadeIn">

 {/* Close Button */}
 <button
 onClick={() => setShowRestockModal(false)}
 className="absolute top-4 right-4 text-gray-500 hover:text-red-500"
 >
 <X />
 </button>

 {/* Header */}
 <h2 className="text-xl font-bold mb-1">
 {t("restockProduct")}
 </h2>

 <p className="text-gray-500 mb-4">
 {t("updateInventory")}
 </p>

 {/* Product Info Card */}
 <div className="bg-gray-50 rounded-xl p-4 mb-4 space-y-2">
 <p className="font-semibold text-lg">
 {selectedProduct.name}
 </p>

 <p className="text-sm text-gray-600">
 Category: {selectedProduct.category}
 </p>

 <p className="text-sm">
 Stock:{" "}
 <span className="font-bold">
 {selectedProduct.stock}
 </span>
 </p>
 </div>

 {/* Pricing Overview */}
 <div className="grid grid-cols-3 gap-2 mb-4 text-center">
 <div className="bg-green-50 p-2 rounded-lg">
 <p className="text-xs text-gray-500">Standard</p>
 <p className="font-bold text-green-600">
 PKR {selectedProduct.standardPrice}
 </p>
 </div>

 <div className="bg-blue-50 p-2 rounded-lg">
 <p className="text-xs text-gray-500">Premium</p>
 <p className="font-bold text-blue-600">
 PKR {selectedProduct.premiumPrice}
 </p>
 </div>

 <div className="bg-yellow-50 p-2 rounded-lg">
 <p className="text-xs text-gray-500">Gold</p>
 <p className="font-bold text-yellow-600">
 PKR {selectedProduct.goldPrice}
 </p>
 </div>
 </div>

 {/* Quantity Input */}
 <input
 type="number"
 placeholder="Enter restock quantity"
 value={restockQty}
 onChange={(e) => setRestockQty(e.target.value)}
 className="w-full border rounded-xl p-3 mb-4 focus:ring-2 focus:ring-blue-500 outline-none"
 />

 {/* Action Button */}
 <button
 onClick={handleRestock}
 className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 text-white py-3 rounded-xl font-semibold hover:scale-[1.02] transition"
 >
 Confirm Restock
 </button>
 </div>
 </div>
)}
 </div>
 );
}