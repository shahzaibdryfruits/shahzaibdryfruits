import { useTranslation } from "react-i18next";
import { actualCost } from "../../utils/finance.js";
import { useState, useEffect, useCallback } from "react";
import {
  Plus, Search, Pencil, Trash2, Package,
  ChevronDown, Loader2,
  ShoppingBag, X,
  Phone, PackagePlus
} from "lucide-react";

import { db } from "../../firebase";
import { useApp } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { ProductModal } from "./ProductModal.jsx";
import { mergePurchases } from "../../utils/purchases.js";
import {
  collection, addDoc, updateDoc,
  doc, serverTimestamp, increment
} from "firebase/firestore";


// ── Toast ──────────────────────────────────────
function Toast({ toasts }) {
  return (
    <div className="fixed top-4 start-1/2 -translate-x-1/2 z-[200] flex flex-col gap-2 pointer-events-none w-full max-w-sm px-4">
      {toasts.map(t => (
        <div key={t.id} className={`flex items-center gap-3 px-4 py-3 rounded-2xl shadow-lg text-sm font-semibold pointer-events-auto ${t.type === "success" ? "bg-emerald-600 text-white" : "bg-red-500 text-white"}`}>
          <span>{t.type === "success" ? "✓" : "✕"}</span>
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}

function useToast() {
  const [toasts, setToasts] = useState([]);
  const show = useCallback((message, type = "success") => {
    const id = Date.now();
    setToasts(p => [...p, { id, message, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3000);
  }, []);
  return { toasts, show };
}


// ── Delete Confirm ─────────────────────────────
function DeleteModal({ open, onClose, onConfirm, saving, productName }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-5">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-xs p-6 text-center">
        <div className="w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center mx-auto mb-3">
          <Trash2 size={22} className="text-red-500" />
        </div>
        <h2 className="text-[15px] font-bold text-gray-900 mb-1">Delete product?</h2>
        <p className="text-sm text-gray-400 mb-5 leading-relaxed">
          <span className="text-gray-600 font-semibold">"{productName}"</span> will be permanently removed.
        </p>
        <div className="flex gap-2.5">
          <button onClick={onClose} className="flex-1 py-2.5 border border-gray-200 rounded-xl font-semibold text-gray-600 text-sm hover:bg-gray-50 transition-colors">Cancel</button>
          <button onClick={onConfirm} disabled={saving} className="flex-1 py-2.5 bg-red-500 hover:bg-red-600 disabled:bg-gray-200 text-white rounded-xl font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors">
            {saving ? <><Loader2 size={13} className="animate-spin" />…</> : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Quick Restock ──────────────────────────────
function RestockModal({ open, product, onClose, onConfirm, saving }) {
  const [piece, setPiece] = useState("");
  const [cotton, setCotton] = useState("");
  const [actualPrice, setActualPrice] = useState("");
  const [actualCottonPrice, setActualCottonPrice] = useState("");
  const { t: ft } = useTranslation("finance");

  useEffect(() => {
    if (open) { setPiece(""); setCotton(""); setActualPrice(product?.actualPrice ?? ""); setActualCottonPrice(product?.actualCottonPrice ?? ""); }
  }, [open, product]);

  if (!open || !product) return null;
  const pieceAdd = Number(piece) || 0;
  const cottonAdd = Number(cotton) || 0;
  const invalid = [actualPrice, actualCottonPrice].some(v => String(v).trim() !== "" && actualCost(v) === null) || !Number.isFinite(pieceAdd) || !Number.isFinite(cottonAdd) || pieceAdd < 0 || cottonAdd < 0;
  const curPiece = product.stock != null ? product.stock : (product.itemQuantity ?? 0);
  const curCotton = product.cottonQuantity ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-5">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-md" onClick={onClose} />
      <div className="glass-card relative w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 max-h-[92dvh] overflow-y-auto">
        <div className="flex justify-center pt-1 pb-3 sm:hidden">
          <div className="w-10 h-1 bg-gray-300/70 rounded-full" />
        </div>
        <div className="flex items-center gap-2.5 mb-1">
          <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 flex items-center justify-center">
            <PackagePlus size={18} className="text-emerald-600" />
          </div>
          <h2 className="text-[15px] font-bold text-gray-900">Restock</h2>
        </div>
        <p className="text-sm text-gray-500 mb-4 truncate">{product.name || product.productName}</p>

        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-2xl border border-amber-200/70 bg-amber-50/50 p-3">
            <div className="flex-1">
              <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wide">Pieces</p>
              <p className="text-xs text-gray-400">In stock: {curPiece}{pieceAdd > 0 ? ` → ${curPiece + pieceAdd}` : ""}</p>
            </div>
            <input
              type="number" min="0" placeholder="+ Add" value={piece}
              onChange={(e) => setPiece(e.target.value)}
              className="w-24 px-3 py-2 text-sm rounded-xl border border-amber-200 bg-white/80 text-center font-semibold focus:outline-none focus:ring-2 focus:ring-amber-300"
            />
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-sky-200/70 bg-sky-50/50 p-3">
            <div className="flex-1">
              <p className="text-[11px] font-bold text-sky-700 uppercase tracking-wide">Cottons</p>
              <p className="text-xs text-gray-400">In stock: {curCotton}{cottonAdd > 0 ? ` → ${curCotton + cottonAdd}` : ""}</p>
            </div>
            <input
              type="number" min="0" placeholder="+ Add" value={cotton}
              onChange={(e) => setCotton(e.target.value)}
              className="w-24 px-3 py-2 text-sm rounded-xl border border-sky-200 bg-white/80 text-center font-semibold focus:outline-none focus:ring-2 focus:ring-sky-300"
            />
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {[[product.unit || "Piece", actualPrice, setActualPrice], [product.subUnit || "Cotton", actualCottonPrice, setActualCottonPrice]].map(([label, value, setter], index) => <label key={index} className="block text-xs font-semibold text-gray-600">{ft("actualRate")} · PKR / {label}<input type="number" min="0" step="any" value={value} onChange={(e) => setter(e.target.value)} placeholder={ft("costPlaceholder")} className="w-full mt-1.5 rounded-xl border border-gray-200 px-3 py-2 text-sm" /></label>)}
          <p className="text-[11px] text-gray-500 leading-relaxed">{ft("currentCostHelp")}</p>
          {invalid && <p className="text-xs text-red-600">{ft("invalidAmount")}</p>}
        </div>
        <div className="flex gap-2.5 mt-6">
          <button onClick={onClose} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-500 hover:bg-gray-50 text-sm">Cancel</button>
          <button
            onClick={() => onConfirm(pieceAdd, cottonAdd, { actualPrice: actualCost(actualPrice), actualCottonPrice: actualCost(actualCottonPrice) })}
            disabled={saving || invalid || (pieceAdd <= 0 && cottonAdd <= 0)}
            className="flex-[2] py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white rounded-xl font-semibold text-sm flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <PackagePlus size={15} />}
            {saving ? "Saving…" : "Add Stock"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Category colours ───────────────────────────
// The dot beside a product name is the only decorative colour on the row, so
// it has to stay put: staff learn "rice is purple". Picking by list position
// meant adding a product in a new category — or removing the last product of
// one — reshuffled every other category's colour. Hashing the NAME pins each
// category to one colour for good, independent of what else exists.
// Deliberately avoids the brand teal (that reads as "primary action") and the
// red/amber status pair (that reads as "stock warning"). These eight are
// decorative only, and each is visually distinct from the other seven.
const CAT_COLORS = [
  { bg: "bg-violet-50",  text: "text-violet-700",  dot: "bg-violet-500",  ring: "border-violet-200" },
  { bg: "bg-sky-50",     text: "text-sky-700",     dot: "bg-sky-500",     ring: "border-sky-200" },
  { bg: "bg-purple-50",  text: "text-purple-700",  dot: "bg-purple-500",  ring: "border-purple-200" },
  { bg: "bg-rose-50",    text: "text-rose-700",    dot: "bg-rose-500",    ring: "border-rose-200" },
  { bg: "bg-teal-50",    text: "text-teal-700",    dot: "bg-teal-500",    ring: "border-teal-200" },
  { bg: "bg-fuchsia-50", text: "text-fuchsia-700", dot: "bg-fuchsia-500", ring: "border-fuchsia-200" },
  { bg: "bg-pink-50",    text: "text-pink-700",    dot: "bg-pink-500",    ring: "border-pink-200" },
  { bg: "bg-orange-50",  text: "text-orange-700",  dot: "bg-orange-500",  ring: "border-orange-200" },
];
function hashCategory(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(h);
}
function getCatColor(category) {
  if (!category) return CAT_COLORS[0];
  return CAT_COLORS[hashCategory(String(category)) % CAT_COLORS.length];
}

// ── Stock status ───────────────────────────────
// Colour is spent on the one thing this screen is actually for: spotting what
// needs reordering. Amber and red here are deliberately the ONLY warm colours
// on a row, so they read as a signal rather than decoration.
const LOW_STOCK_AT = 5;
function stockTone(qty) {
  const n = Number(qty) || 0;
  if (n <= 0) return { chip: "bg-red-50 text-red-700 border-red-200", dot: "bg-red-500", flag: "OUT" };
  if (n <= LOW_STOCK_AT) return { chip: "bg-amber-50 text-amber-800 border-amber-300", dot: "bg-amber-500", flag: "LOW" };
  return { chip: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500", flag: null };
}

// ── Tier display configs ───────────────────────
// Muted and distinct from the stock palette — a tier label must never be
// mistaken for a stock warning.
const ITEM_TIERS = [
  { key: "gold",     colLabel: "GOLD",     labelColor: "text-amber-600",  valColor: "text-gray-900" },
  { key: "premium",  colLabel: "PREMIUM",  labelColor: "text-indigo-500", valColor: "text-gray-900" },
  { key: "standard", colLabel: "STANDARD", labelColor: "text-slate-400",  valColor: "text-gray-900" },
];
const COTTON_TIERS = [
  { key: "gold",     colLabel: "GOLD BULK", labelColor: "text-amber-600",  valColor: "text-gray-900" },
  { key: "premium",  colLabel: "PREM BULK", labelColor: "text-indigo-500", valColor: "text-gray-900" },
  { key: "standard", colLabel: "STD BULK",  labelColor: "text-slate-400",  valColor: "text-gray-900" },
];

// ── Pricing Panel (expanded — matches screenshot) ──
function PricingPanel({ icon, title, quantity, unit, tiers, priceData, borderColor, headerBg }) {
  const activeTiers = tiers.filter(t => (priceData[t.key] ?? 0) > 0);
  const hasQty = (quantity ?? 0) > 0;
  if (!activeTiers.length && !hasQty) return null;

  return (
    <div className={`flex-1 min-w-0 rounded-2xl border ${borderColor} bg-white overflow-hidden`}>
      {/* Header */}
      <div className={`flex items-center gap-2 px-3 py-2.5 ${headerBg} border-b border-gray-100`}>
        <span className="text-base leading-none select-none">{icon}</span>
        <span className="text-[10px] font-extrabold text-gray-500 uppercase tracking-widest leading-tight">{title}</span>
      </div>

      {/* Tier columns */}
      {activeTiers.length > 0 ? (
        <div className="flex divide-x divide-gray-100">
          {activeTiers.map(t => (
            <div key={t.key} className="flex-1 flex flex-col items-center py-3 px-1 gap-0.5">
              <span className={`text-[9px] font-extrabold uppercase tracking-widest ${t.labelColor}`}>
                {t.colLabel}
              </span>
              <span className="text-[9px] font-semibold text-gray-400 mt-0.5">PKR</span>
              <span className={`text-[15px] font-black tabular-nums mt-0.5 ${t.valColor}`}>
                {(priceData[t.key] ?? 0).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="px-3 py-3 text-[11px] text-gray-300 italic">No prices set</div>
      )}
    </div>
  );
}

// ── Product Row ────────────────────────────────
function ProductRow({ product, onEdit, onDelete, onRestock }) {
  const { t: ft } = useTranslation("finance");
  const [expanded, setExpanded] = useState(false);
  const catColor = getCatColor(product.category);

  const itemPriceData = {
    gold: product.goldPrice,
    premium: product.premiumPrice,
    standard: product.standardPrice,
  };
  const cottonPriceData = {
    gold: product.goldCottonPrice,
    premium: product.premiumCottonPrice,
    standard: product.standardCottonPrice,
  };

  // `stock` is kept in sync with POS sales; fall back to the original itemQuantity
  const itemQty = product.stock != null ? product.stock : (product.itemQuantity ?? 0);
  const cottonQty = product.cottonQuantity ?? 0;
  const hasItemPrices   = Object.values(itemPriceData).some(v => (v ?? 0) > 0);
  const hasCottonPrices = Object.values(cottonPriceData).some(v => (v ?? 0) > 0);
  const hasItemQty      = (itemQty ?? 0) > 0;
  const hasCottonQty    = cottonQty > 0;
  // A bucket the product actually trades in — shown even at zero, because
  // "this one is OUT" is the most useful thing this list can tell you. A
  // bucket the shop doesn't stock at all stays hidden.
  const hasItemStock    = hasItemQty || hasItemPrices;
  const hasCottonStock  = hasCottonQty || hasCottonPrices;
  const itemTone        = stockTone(itemQty);
  const cottonTone      = stockTone(cottonQty);
  const hasExpandable   = hasItemPrices || hasCottonPrices || hasItemQty || hasCottonQty;

  // Cheapest item price for compact preview
  const prices   = Object.values(itemPriceData).filter(v => v > 0);
  const minPrice = prices.length ? Math.min(...prices) : null;
  const maxPrice = prices.length ? Math.max(...prices) : null;

  // Standard rate for right-side badge (mirrors screenshot: top-right shows "STANDARD RATE")
  const standardRate = (product.standardPrice ?? 0) > 0 ? product.standardPrice : null;

  // Registered date — handles both a Firestore Timestamp and an ISO string
  // (context-provided products normalize createdAt to a string).
  const registeredDate = product.createdAt
    ? new Date(product.createdAt.toDate ? product.createdAt.toDate() : product.createdAt)
        .toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })
    : null;

  // Nothing sellable left in any bucket the product trades in — worth calling
  // out at the whole-row level, not just on a chip.
  const isFullyOut =
    (hasItemStock || hasCottonStock) &&
    (!hasItemStock || itemQty <= 0) &&
    (!hasCottonStock || cottonQty <= 0);

  return (
    <div className={`mx-3 mb-2.5 bg-white rounded-2xl border shadow-sm overflow-hidden transition-colors ${
      isFullyOut ? "border-red-200 ring-1 ring-red-100" : "border-gray-100 hover:border-gray-200"
    }`}>

      {/* ── Main row ── */}
      <div
        className="flex items-start gap-3 px-4 pt-3.5 pb-3 cursor-pointer active:bg-gray-50/80 transition-colors select-none"
        onClick={() => hasExpandable && setExpanded(e => !e)}
      >
        {/* Left: dot + info */}
        <div className="flex items-start gap-2.5 flex-1 min-w-0">
          <div className={`w-2 h-2 rounded-full shrink-0 mt-[5px] ${catColor.dot}`} />
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-bold text-gray-900 leading-snug truncate">
              {product.name || product.productName}
              {product.flavor && (
                <span className="ml-2 text-[11px] font-semibold text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                  {product.flavor}
                </span>
              )}
            </p>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              {product.category && (
                <span className={`text-[10px] font-bold ${catColor.text}`}>{product.category}</span>
              )}
              {product.companyName && (
                <><span className="text-gray-200 text-[10px]">·</span>
                <span className="text-[10px] text-gray-400 truncate max-w-[100px]">
                   {product.companyName}
                </span></>
              )}
            </div>

            {/* Stock badges — tinted by how urgent the level is, so a scan of
                the list surfaces the reorder list without reading numbers. */}
            {(hasItemStock || hasCottonStock) && (
              <div className="flex gap-1.5 mt-2 flex-wrap">
                {hasItemStock && (
                  <span className={`inline-flex items-center gap-1.5 text-[10px] font-bold border rounded-full px-2.5 py-1 ${itemTone.chip}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${itemTone.dot}`} />
                    {itemQty > 0 ? `${itemQty} ${product.unit || "unit"}` : `No ${product.unit || "unit"}`}
                    {itemTone.flag && <span className="opacity-70">· {itemTone.flag}</span>}
                  </span>
                )}
                {hasCottonStock && (
                  <span className={`inline-flex items-center gap-1.5 text-[10px] font-bold border rounded-full px-2.5 py-1 ${cottonTone.chip}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${cottonTone.dot}`} />
                    {cottonQty > 0 ? `${cottonQty} ${product.subUnit || "Cotton"}` : `No ${product.subUnit || "Cotton"}`}
                    {cottonTone.flag && <span className="opacity-70">· {cottonTone.flag}</span>}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: standard rate + unit + actions */}
        <div className="flex flex-col items-end gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
          {standardRate !== null && !expanded && (
            <div className="text-right">
              <p className="text-[8px] font-extrabold text-gray-400 uppercase tracking-widest">Standard Rate</p>
              <p className="text-[11px] font-black text-gray-700 tabular-nums">
                PKR <span className="text-[16px]">{standardRate.toLocaleString()}</span>
              </p>
            </div>
          )}
          <div className="flex items-center gap-0.5">
            {/* Unit is reference info, not a status — neutral so it doesn't
                compete with the stock chips for attention. */}
            <span className="text-[9px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-md me-1">
              {(product.unitValue ?? 0) > 0 ? `${product.unitValue} ` : ""}{product.unit}
            </span>
            {/* Icons rest neutral and pick up their colour on hover. The old
                hardcoded `color` props painted them in permanently, which is
                what made the row feel noisy and killed the hover affordance. */}
            <button
              onClick={onRestock}
              className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition-colors"
              aria-label="Restock"
            >
              <PackagePlus size={14} />
            </button>
            <button
              onClick={onEdit}
              className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
              aria-label="Edit"
            >
              <Pencil size={13} />
            </button>
            <button
              onClick={onDelete}
              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
              aria-label="Delete"
            >
              <Trash2 size={13} />
            </button>
            {hasExpandable && (
              <ChevronDown
                size={14}
                className={`text-gray-300 transition-transform duration-200 ml-0.5 ${expanded ? "rotate-180" : ""}`}
                onClick={() => setExpanded(e => !e)}
              />
            )}
          </div>
        </div>
      </div>

      {/* ── Expanded Pricing Drawer ── */}
      {expanded && hasExpandable && (
        <div className="border-t border-gray-100 px-3.5 pt-3 pb-0 bg-gray-50/40">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-3 text-xs text-gray-600">
            {[[product.unit || "Piece", product.actualPrice], [product.subUnit || "Cotton", product.actualCottonPrice]].map(([label, rate], index) => <p key={index} className="rounded-xl bg-emerald-50 border border-emerald-100 p-3">{ft("actualRate")} / {label}: <strong className={rate == null ? "text-amber-700" : "text-emerald-800"}>{rate == null ? ft("missingCost") : `PKR ${Number(rate).toLocaleString()}`}</strong></p>)}
          </div>
          {/* Two pricing panels side by side */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {(hasItemPrices || hasItemQty) && (
              <PricingPanel
                title="Per-unit pricing"
                quantity={itemQty}
                unit={product.unit}
                tiers={ITEM_TIERS}
                priceData={itemPriceData}
                borderColor="border-gray-200"
                headerBg="bg-slate-50"
              />
            )}
            {(hasCottonPrices || hasCottonQty) && (
              <PricingPanel
                title="Bulk pricing"
                quantity={cottonQty}
                unit={product.subUnit || "Cotton"}
                tiers={COTTON_TIERS}
                priceData={cottonPriceData}
                borderColor="border-gray-200"
                headerBg="bg-slate-50"
              />
            )}
          </div>

          {/* Contact / registered footer strip */}
          {(product.contactNumber || registeredDate) && (
            <div className="flex items-center justify-between mt-3 px-0.5 py-2.5 border-t border-gray-100">
              {product.contactNumber ? (
                <span className="flex items-center gap-1.5 text-[10px] font-semibold text-gray-400">
                  <Phone size={10} className="text-gray-400" />
                  Contact Supplier: {product.contactNumber}
                </span>
              ) : <span />}
              {registeredDate && (
                <span className="text-[10px] text-gray-300 font-medium">
                  Registered: {registeredDate}
                </span>
              )}
            </div>
          )}
          <div className="h-1" />
        </div>
      )}
    </div>
  );
}

// ── Main ───────────────────────────────────────
function Products() {
  const { toasts, show: toast } = useToast();
  // Reuse the single shared `products` listener from AppContext instead of a
  // second collection subscription here — avoids doubling Firestore reads.
  const { products, isLoading: loading, deleteProduct } = useApp();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");
  const [showModal, setShowModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [restockTarget, setRestockTarget] = useState(null);
  const [saving, setSaving] = useState(false);

  const categories = ["All", ...Array.from(new Set(products.map(p => p.category).filter(Boolean)))];

  const filtered = products.filter(p => {
    const q = searchQuery.toLowerCase();
    const matchesSearch = (
      (p.name || p.productName || "").toLowerCase().includes(q) ||
      (p.category || "").toLowerCase().includes(q) ||
      (p.companyName || "").toLowerCase().includes(q) ||
      (p.contactNumber || "").toLowerCase().includes(q)
    );
    const matchesCategory = activeCategory === "All" || p.category === activeCategory;
    return matchesSearch && matchesCategory;
  });

  const pager = usePagination(filtered, 12);

  // Counted across the whole catalogue, not the current filter — "what do I
  // need to buy?" is a question about the shop, not about this search.
  const attention = products.reduce(
    (acc, p) => {
      const itemQty = p.stock != null ? p.stock : (p.itemQuantity ?? 0);
      const cottonQty = p.cottonQuantity ?? 0;
      const tradesItem = itemQty > 0 || (p.standardPrice ?? 0) > 0 || (p.premiumPrice ?? 0) > 0 || (p.goldPrice ?? 0) > 0;
      const tradesCotton = cottonQty > 0 || (p.standardCottonPrice ?? 0) > 0 || (p.premiumCottonPrice ?? 0) > 0 || (p.goldCottonPrice ?? 0) > 0;
      if (!tradesItem && !tradesCotton) return acc;
      const levels = [];
      if (tradesItem) levels.push(itemQty);
      if (tradesCotton) levels.push(cottonQty);
      if (levels.every((n) => n <= 0)) acc.out += 1;
      else if (levels.some((n) => n > 0 && n <= LOW_STOCK_AT)) acc.low += 1;
      return acc;
    },
    { out: 0, low: 0 }
  );

  const handleSave = async (data) => {
    // `purchasesRemovedIds` drives the merge below; it is not a product field.
    const { purchasesRemovedIds = [], ...payload } = data;
    setSaving(true);
    try {
      if (editingProduct) {
        const live = products.find((p) => p.id === editingProduct.id);
        payload.purchases = mergePurchases(live?.purchases, payload.purchases, purchasesRemovedIds);
        await updateDoc(doc(db, "products", editingProduct.id), { ...payload, updatedAt: serverTimestamp() });
        toast("Product updated.");
      } else {
        await addDoc(collection(db, "products"), { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        toast("Product added.");
      }
      setShowModal(false); setEditingProduct(null);
    } catch (err) { console.error(err); toast("Failed to save.", "error"); }
    finally { setSaving(false); }
  };

  const handleRestock = async (pieceAdd, cottonAdd, costs) => {
    if (!restockTarget) return;
    setSaving(true);
    try {
      // increment() avoids reading current stock first — one write, no read.
      const updates = { ...costs, updatedAt: serverTimestamp() };
      if (pieceAdd > 0) { updates.stock = increment(pieceAdd); updates.itemQuantity = increment(pieceAdd); }
      if (cottonAdd > 0) { updates.cottonQuantity = increment(cottonAdd); }
      await updateDoc(doc(db, "products", restockTarget.id), updates);
      toast("Stock added.");
      setRestockTarget(null);
    } catch (err) { console.error(err); toast("Failed to restock.", "error"); }
    finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      // Goes through AppContext rather than writing here: that path soft-deletes
      // (restorable from the Recycle Bin for 60 days) and records the matching
      // "Deleted" stock-history entry in the same batch.
      await deleteProduct(deleteTarget.id);
      toast("Product deleted."); setDeleteTarget(null);
    } catch (err) { console.error(err); toast("Failed to delete.", "error"); }
    finally { setSaving(false); }
  };

  return (
    <div className="min-h-screen bg-gray-50/60">
      <Toast toasts={toasts} />

      {/* Header */}
      <div className="bg-white border-b border-gray-100 px-4 pt-5 pb-3 sticky top-0 z-10">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-600 rounded-xl">
              <ShoppingBag size={17} className="text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-[17px] font-extrabold text-gray-900 leading-tight">Products</h1>
              {/* The reorder list, up front. Silent when nothing needs buying,
                  so the colour only ever appears when it means something. */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-[11px] text-gray-400 font-medium">{products.length} total</p>
                {attention.out > 0 && (
                  <span className="text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-full px-1.5">
                    {attention.out} out
                  </span>
                )}
                {attention.low > 0 && (
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-300 rounded-full px-1.5">
                    {attention.low} low
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            onClick={() => { setEditingProduct(null); setShowModal(true); }}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white px-4 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm"
          >
            <Plus size={16} strokeWidth={2.5} />
            Add Product
          </button>
        </div>

        {/* Search */}
        <div className="relative">
          <Search size={14} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search products…"
            className="w-full ps-9 pe-9 py-2.5 text-sm border border-gray-200 rounded-xl focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 focus:outline-none bg-gray-50 transition-all placeholder:text-gray-300"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery("")} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
              <X size={14} />
            </button>
          )}
        </div>

        {/* Category pills */}
        {categories.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-0.5 mt-3 scrollbar-hide -mx-1 px-1">
            {categories.map((cat) => {
              const isAll = cat === "All";
              const isActive = activeCategory === cat;
              // Same hash the row dot uses, so a category's pill and its dots
              // are always the identical colour.
              const color = isAll ? null : getCatColor(cat);
              return (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-bold transition-all border ${
                    isActive
                      ? isAll
                        ? "bg-slate-900 text-white border-slate-900"
                        : `${color.bg} ${color.text} ${color.ring}`
                      : "bg-white text-slate-500 border-gray-200 hover:border-gray-300 hover:text-slate-700"
                  }`}
                >
                  {/* The same dot that marks this category on every row, so the
                      filter and the list speak one colour language. */}
                  {!isAll && <span className={`w-1.5 h-1.5 rounded-full ${color.dot}`} />}
                  {cat}
                  {!isAll && (
                    <span className={`text-[9px] font-bold ${isActive ? "opacity-60" : "text-gray-300"}`}>
                      {products.filter(p => p.category === cat).length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Result count */}
      {!loading && products.length > 0 && (
        <div className="px-4 pt-3 pb-1">
          <p className="text-[11px] text-gray-400 font-semibold">
            {filtered.length} {filtered.length === 1 ? "product" : "products"}
            {activeCategory !== "All" ? ` in ${activeCategory}` : ""}
          </p>
        </div>
      )}

      {/* List */}
      <div className="pt-2 pb-8">
        {loading ? (
          <div className="flex items-center justify-center py-20 gap-3 text-gray-400">
            <Loader2 size={22} className="animate-spin text-emerald-500" />
            <span className="text-sm font-medium">Loading…</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
            <div className="w-16 h-16 bg-gray-100 rounded-2xl flex items-center justify-center mb-4">
              <Package size={28} className="text-gray-300" />
            </div>
            <p className="text-sm font-bold text-gray-400">
              {searchQuery ? "No results found" : activeCategory !== "All" ? `No products in ${activeCategory}` : "No products yet"}
            </p>
            <p className="text-xs text-gray-300 mt-1">
              {searchQuery ? "Try a different search." : 'Tap "Add" to get started.'}
            </p>
          </div>
        ) : (
          <>
            {pager.pageItems.map((p, i) => (
              <ProductRow
                key={p.id}
                product={p}
                onEdit={() => { setEditingProduct(p); setShowModal(true); }}
                onDelete={() => setDeleteTarget(p)}
                onRestock={() => setRestockTarget(p)}
              />
            ))}
            <div className="mx-3">
              <Pagination
                page={pager.page}
                totalPages={pager.totalPages}
                from={pager.from}
                to={pager.to}
                total={pager.total}
                onChange={pager.setPage}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm mt-1"
              />
            </div>
          </>
        )}
      </div>

      <ProductModal
        open={showModal}
        onClose={() => { setShowModal(false); setEditingProduct(null); }}
        editingProduct={editingProduct}
        onSave={handleSave}
        saving={saving}
      />
      <DeleteModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        saving={saving}
        productName={deleteTarget?.name || deleteTarget?.productName}
      />
      <RestockModal
        open={!!restockTarget}
        product={restockTarget}
        onClose={() => setRestockTarget(null)}
        onConfirm={handleRestock}
        saving={saving}
      />
    </div>
  );
}

export { Products };
