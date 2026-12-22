import { useEffect, useState } from "react";
import { useApp } from "../../context/AppContext.jsx";
import {
  Package, X, CheckCircle, Star, Sparkles, Zap, Minus, Plus, ShoppingBag
} from "lucide-react";
import {
  getPrice, kindStock, availableKinds, KIND_LABEL, CAT_CONFIG, measureInfo, friendlyMeasure, roundMoney
} from "../../utils/saleHelpers.js";

// Shared "add a line" popup — used both by the POS checkout cart and by the
// bill editor, so a cashier gets the exact same sale-type / pricing-tier /
// by-weight options whether they're building a sale or correcting one after
// the fact. `onAdd(product, category, quantity, kind, opts)` mirrors
// addToCart's signature; `opts.manualUnitPrice`/`opts.measureLabel` are only
// set for a weighed/by-price line.
function AddToCartPopup({ product, onClose, onAdd, onSaveRate }) {
  const { t } = useApp();
  const kinds = availableKinds(product);
  // Display label for a sale kind uses the product's configured unit names
  // (e.g. "Bag" for piece-stock, "Bottle" for the secondary/cotton stock).
  const kindLabel = (k) => k === "cotton" ? (product.subUnit || "Cotton") : (product.unit || KIND_LABEL.piece);
  const [kind, setKind] = useState(kinds[0] || "piece");
  const [category, setCategory] = useState("standard");
  const [quantity, setQuantity] = useState(1);

  const measure = measureInfo(product.unit);
  // Whole Units is the default even for weight/volume goods — most sales here
  // are whole units, and By Weight is one tap away when it's needed.
  const [weighMode, setWeighMode] = useState(false);
  // Within weigh mode, By Price (enter rupees → auto weight) opens first, since
  // customers usually ask for "PKR 500 of rice" rather than a weight.
  // Falls back to By Weight when the product has no rate, because the By Price
  // button is disabled without one and we must not open on a dead tab.
  const [byPrice, setByPrice] = useState(() => getPrice(product, "standard", "piece") > 0);
  const [amount, setAmount] = useState("");
  const [amountUnit, setAmountUnit] = useState(measure ? measure.options[0][0] : "");
  // Empty means "use the calculated price"; typing here overrides it.
  const [priceOverride, setPriceOverride] = useState("");
  const [priceEntry, setPriceEntry] = useState(""); // rupee amount when selling by price
  // Rate typed in here when the product has none saved yet.
  const [rateDraft, setRateDraft] = useState("");

  const maxStock = kindStock(product, kind);
  const price = getPrice(product, category, kind);
  const total = price * quantity;

  // Weighing is always against the PRIMARY stock: measureInfo() is derived from
  // product.unit, so pricing or stock-checking a weighed line against the
  // cotton/bulk bucket would be measuring one thing and deducting another.
  const WEIGH_KIND = "piece";
  const weighMaxStock = kindStock(product, WEIGH_KIND);

  // Per-stock-unit rate (e.g. PKR 1000 per Kg) for the SELECTED tier. For a
  // measure-unit product the tier price already IS this rate, which is why
  // there's no separate per-kg field — two fields holding the same number
  // would drift apart the first time someone edited one and not the other.
  // This must follow `category`: reading it from "standard" is what made a
  // Premium weighed sale silently bill at the standard rate.
  const savedRate = getPrice(product, category, WEIGH_KIND);
  const hasSavedRate = savedRate > 0;
  const effectiveRate = hasSavedRate ? savedRate : (Number(rateDraft) || 0);

  // Switching to a tier with no rate on file would otherwise leave the By Price
  // panel open with a zero rate, silently producing a zero weight.
  const useByPrice = byPrice && effectiveRate > 0;

  const byPriceTotal = Number(priceEntry) || 0;
  const byPriceAmountInStock = effectiveRate > 0 ? byPriceTotal / effectiveRate : 0;

  // weigh-mode computations (branch on by-amount vs by-price)
  const factor = measure ? (measure.options.find(([u]) => u === amountUnit)?.[1] || 1) : 1;
  const amountInStock = useByPrice ? byPriceAmountInStock : (Number(amount) || 0) * factor; // in the product's stock unit
  // The point of the rate: enter 500 g of a PKR 1000/Kg product and the price
  // fills itself in as 500. Still fully overridable — haggling is normal, and
  // the cashier must always be able to key the number they actually agreed.
  const calculatedPrice = roundMoney(amountInStock * effectiveRate);
  const priceIsCalculated = priceOverride === "";
  const weighTotal = useByPrice
    ? byPriceTotal
    : (priceIsCalculated ? calculatedPrice : Number(priceOverride) || 0);
  const weighValid = amountInStock > 0 && weighTotal > 0 && amountInStock <= weighMaxStock + 1e-9;
  const weighMeasureLabel = useByPrice ? friendlyMeasure(amountInStock, product.unit) : `${amount} ${amountUnit}`;

  // Clamp quantity when switching kind to the new kind's stock.
  const switchKind = (k) => {
    setKind(k);
    setQuantity((q) => Math.min(Math.max(1, q), Math.max(1, kindStock(product, k))));
  };

  const handleAdd = () => {
    if (weighMode && measure) {
      if (!weighValid) return;
      // Remember a rate typed in here, so this product is priced automatically
      // from the next sale onward. That's the whole point of entering it at the
      // counter rather than editing every product up front.
      if (!hasSavedRate && Number(rateDraft) > 0) {
        // Saved against the tier it was typed for — writing a Premium rate
        // into the Standard price would corrupt the other tiers.
        onSaveRate?.(product.id, Number(rateDraft), category);
      }
      // Carries the SELECTED tier, not a hardcoded "standard": the cart line,
      // the receipt and the sales record all read this.
      onAdd(product, category, amountInStock, WEIGH_KIND, {
        manualUnitPrice: weighTotal / amountInStock,
        measureLabel: weighMeasureLabel
      });
    } else {
      onAdd(product, category, quantity, kind);
    }
    onClose();
  };

  // Completes the keyboard path: the popup is reached with Enter from the
  // search box, so it has to be dismissable and confirmable without a mouse.
  // Enter is ignored while focus is in a button, so Space/Enter on a chip
  // (kind, category, weigh mode) still toggles it rather than submitting.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Enter" && (e.target?.tagName || "").toLowerCase() !== "button") {
        e.preventDefault();
        handleAdd();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // Intentionally no dependency array: handleAdd closes over quantity, kind
    // and the weigh-mode fields, so a stale listener would add the wrong
    // amount. Re-binding one listener per render is far cheaper than that bug.
  });

  // One definition, rendered in BOTH modes. It previously lived only in the
  // Whole Units branch, so a cashier switching to By Weight lost the tier
  // control entirely — and with it any way to see which tier was being charged.
  const tierSelector = (
    <div>
      <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">{t("selectPricingTier") || "Select Pricing Tier"}</p>
      <div className="grid grid-cols-3 gap-2">
        {["standard", "premium", "gold"].map((cat) => {
          const cfg = CAT_CONFIG[cat];
          // In weigh mode the price shown is the per-unit RATE for that tier,
          // which is exactly what the weighed line is billed from.
          const catPrice = getPrice(product, cat, weighMode && measure ? WEIGH_KIND : kind);
          const isSelected = category === cat;
          return (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`relative p-3 rounded-2xl border-2 transition-all text-left ${
                isSelected
                  ? `border-current ${cfg.color} ${cfg.bg} shadow-md ring-2 ${cfg.ring} ring-offset-1`
                  : "border-gray-200 bg-white hover:border-gray-300"
              }`}
            >
              {isSelected && (
                <span className="absolute top-1.5 end-1.5 w-4 h-4 bg-current rounded-full flex items-center justify-center">
                  <CheckCircle size={10} className="text-white" />
                </span>
              )}
              <div className={`w-6 h-6 rounded-lg mb-1.5 bg-gradient-to-br ${cfg.gradient} flex items-center justify-center`}>
                {cat === "gold" ? <Star size={12} className="text-white" /> :
                 cat === "premium" ? <Sparkles size={12} className="text-white" /> :
                 <Zap size={12} className="text-white" />}
              </div>
              <p className={`text-xs font-bold ${isSelected ? cfg.color : "text-gray-600"}`}>{cfg.label}</p>
              <p className={`text-sm font-extrabold mt-0.5 ${isSelected ? cfg.color : "text-gray-800"}`}>
                PKR {catPrice.toLocaleString()}
                {weighMode && measure && catPrice > 0 && (
                  <span className="text-[10px] font-bold text-gray-400">/{product.unit}</span>
                )}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full sm:max-w-md glass-card rounded-t-3xl sm:rounded-3xl overflow-hidden animate-slide-up">
        <div className="flex justify-center pt-3 pb-1 sm:hidden">
          <div className="w-10 h-1 bg-gray-200 rounded-full" />
        </div>
        <div className="px-6 pt-4 pb-3 border-b border-gray-100 flex items-start justify-between">
          <div className="flex-1 min-w-0 me-3">
            <p className="text-xs font-semibold text-emerald-600 uppercase tracking-widest mb-0.5">{t("addToCart")}</p>
            <h3 className="text-lg font-bold text-gray-900 leading-tight">{product.name}</h3>
            <p className="text-xs text-gray-400 mt-0.5 flex items-center gap-1">
              <Package size={11} />
              {maxStock} {kindLabel(kind)} · {t("unitsInStock")}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 transition-colors flex-shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5">
          {/* Mode toggle for weight/volume products */}
          {measure && (
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setWeighMode(false)} className={`p-2.5 rounded-xl border-2 text-sm font-bold transition-colors ${!weighMode ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-gray-200 text-gray-500 hover:border-gray-300"}`}>{t("wholeUnits") || "Whole Units"}</button>
              <button onClick={() => setWeighMode(true)} className={`p-2.5 rounded-xl border-2 text-sm font-bold transition-colors ${weighMode ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-gray-200 text-gray-500 hover:border-gray-300"}`}>{t("byWeight") || "By Weight / Manual"}</button>
            </div>
          )}

          {weighMode && measure ? (
            <div className="space-y-4">
              {/* The tier drives the per-unit rate a weighed line is billed
                  from, so it has to be visible and changeable here — not only
                  in Whole Units mode. */}
              {tierSelector}

              {/* Enter by weight, or by a rupee amount (auto-computes the weight). */}
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setByPrice(true)} disabled={effectiveRate <= 0} className={`p-2 rounded-xl border-2 text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${useByPrice ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-gray-200 text-gray-500 hover:border-gray-300"}`}>{t("byPrice") || "By Price (PKR)"}</button>
                <button onClick={() => setByPrice(false)} className={`p-2 rounded-xl border-2 text-xs font-bold transition-colors ${!useByPrice ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-gray-200 text-gray-500 hover:border-gray-300"}`}>{t("byAmount") || "By Weight"}</button>
              </div>

              {/* No rate on file — let it be set right here instead of sending
                  the cashier off to edit the product mid-sale. */}
              {!hasSavedRate && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs font-bold text-amber-800 mb-2">
                    {t("noRateSaved") || "No rate saved for this product"}
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-amber-700 flex-shrink-0">PKR</span>
                    <input
                      type="number" min="0" step="any" value={rateDraft}
                      onChange={(e) => setRateDraft(e.target.value)} placeholder="0" dir="ltr"
                      className="flex-1 min-w-0 px-3 py-2.5 border border-amber-300 bg-white rounded-xl text-base font-semibold focus:outline-none focus:ring-2 focus:ring-amber-400/50 focus:border-amber-500"
                    />
                    <span className="text-xs font-bold text-amber-700 flex-shrink-0">/ {product.unit}</span>
                  </div>
                  <p className="text-[11px] text-amber-700 mt-1.5">
                    {t("rateSavedHint") || "Saved to the product when you add it — you only enter this once."}
                  </p>
                </div>
              )}

              {useByPrice ? (
                <div>
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">{t("amountInRupees") || "Amount in Rupees"} (PKR)</p>
                  <input
                    type="number" min="0" step="any" value={priceEntry}
                    onChange={(e) => setPriceEntry(e.target.value)} placeholder="0" dir="ltr"
                    className="w-full px-3.5 py-3 border border-gray-200 rounded-xl text-base font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500"
                  />
                  <p className="text-[11px] text-gray-400 mt-1.5" dir="ltr">
                    {t("rate") || "Rate"}: PKR {effectiveRate.toLocaleString()}/{product.unit}
                    {byPriceAmountInStock > 0 ? ` → ${weighMeasureLabel}` : ""}
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">{t("amount") || "Amount"}</p>
                    <div className="flex gap-2">
                      <input
                        type="number" min="0" step="any" value={amount}
                        onChange={(e) => setAmount(e.target.value)} placeholder="0" dir="ltr"
                        className="flex-1 px-3.5 py-3 border border-gray-200 rounded-xl text-base font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500"
                      />
                      {measure.options.length > 1 ? (
                        <select
                          value={amountUnit} onChange={(e) => setAmountUnit(e.target.value)}
                          className="px-3 py-3 border border-gray-200 rounded-xl text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400/50"
                        >
                          {measure.options.map(([u]) => <option key={u} value={u}>{u}</option>)}
                        </select>
                      ) : (
                        <span className="px-4 py-3 border border-gray-200 rounded-xl text-sm font-bold bg-gray-50 flex items-center">{amountUnit}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1.5" dir="ltr">
                      {t("inStock") || "in stock"}: {weighMaxStock} {product.unit}
                      {amountInStock > 0 ? ` → -${amountInStock} ${product.unit}` : ""}
                    </p>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-2.5 gap-2">
                      <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">{t("price") || "Price"} (PKR)</p>
                      {!priceIsCalculated && calculatedPrice > 0 && (
                        <button
                          type="button"
                          onClick={() => setPriceOverride("")}
                          className="text-[11px] font-bold text-emerald-600 hover:text-emerald-700"
                        >
                          {t("useCalculated") || "Use calculated"}
                        </button>
                      )}
                    </div>
                    <input
                      type="number" min="0" step="any"
                      value={priceIsCalculated ? (calculatedPrice > 0 ? String(calculatedPrice) : "") : priceOverride}
                      onChange={(e) => setPriceOverride(e.target.value)} placeholder="0" dir="ltr"
                      className="w-full px-3.5 py-3 border border-gray-200 rounded-xl text-base font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500"
                    />
                    {effectiveRate > 0 && (
                      <p className="text-[11px] text-gray-400 mt-1.5" dir="ltr">
                        PKR {effectiveRate.toLocaleString()}/{product.unit}
                        {amountInStock > 0 && ` × ${weighMeasureLabel} = PKR ${calculatedPrice.toLocaleString()}`}
                        {!priceIsCalculated && ` · ${t("edited") || "edited"}`}
                      </p>
                    )}
                  </div>
                </>
              )}
              {amountInStock > weighMaxStock + 1e-9 && (
                <p className="text-xs text-red-500 font-semibold">{t("notEnoughStock") || "Not enough stock"} — {weighMaxStock} {product.unit}</p>
              )}
              <div className="bg-gray-50 rounded-2xl p-3 flex justify-between items-center">
                <span className="text-xs text-gray-400 font-medium" dir="ltr">{useByPrice && amountInStock > 0 ? weighMeasureLabel : t("lineTotal")}</span>
                <span className="text-xl font-extrabold text-gray-900">PKR {weighTotal.toLocaleString()}</span>
              </div>
            </div>
          ) : (
          <>
          {/* Sale kind: Piece vs Cotton (only when product has both) */}
          {kinds.length > 1 && (
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">{t("saleType") || "Sale Type"}</p>
              <div className="grid grid-cols-2 gap-2">
                {kinds.map((k) => {
                  const isSel = kind === k;
                  return (
                    <button
                      key={k}
                      onClick={() => switchKind(k)}
                      className={`p-3 rounded-2xl border-2 transition-all text-center ${isSel ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"}`}
                    >
                      <p className="text-sm font-bold">{kindLabel(k)}</p>
                      <p className="text-xs mt-0.5 opacity-70">{kindStock(product, k)} {t("inStock") || "in stock"}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {tierSelector}

          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">{t("quantity")}</p>
            <div className="flex items-center gap-4">
              <div className="flex items-center bg-gray-100 rounded-2xl p-1 gap-1">
                <button
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="w-10 h-10 rounded-xl bg-white shadow-sm flex items-center justify-center text-gray-700 hover:bg-gray-50 transition-colors font-bold"
                >
                  <Minus size={16} />
                </button>
                <span className="w-12 text-center text-xl font-extrabold text-gray-900">{quantity}</span>
                <button
                  onClick={() => setQuantity((q) => Math.min(maxStock, q + 1))}
                  className="w-10 h-10 rounded-xl bg-white shadow-sm flex items-center justify-center text-gray-700 hover:bg-gray-50 transition-colors font-bold"
                >
                  <Plus size={16} />
                </button>
              </div>
              <div className="flex-1 bg-gray-50 rounded-2xl p-3 text-right">
                <p className="text-xs text-gray-400 font-medium">{t("lineTotal")}</p>
                <p className="text-xl font-extrabold text-gray-900">PKR {total.toLocaleString()}</p>
              </div>
            </div>
          </div>
          </>
          )}
        </div>

        <div className="px-6 pb-6">
          <button
            onClick={handleAdd}
            disabled={weighMode && measure && !weighValid}
            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 active:scale-[0.98] text-white rounded-2xl font-bold text-base transition-all shadow-lg shadow-emerald-200 flex items-center justify-center gap-2.5"
          >
            <ShoppingBag size={20} />
            {t("addToCart")} · PKR {((weighMode && measure ? weighTotal : total) || 0).toLocaleString()}
          </button>
        </div>
      </div>

      <style>{`
        @keyframes slide-up { from { transform: translateY(100%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
        .animate-slide-up { animation: slide-up 0.28s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
        @media (min-width: 640px) {
          @keyframes slide-up { from { transform: scale(0.95) translateY(8px); opacity: 0; } to { transform: scale(1) translateY(0); opacity: 1; } }
        }
      `}</style>
    </div>
  );
}

export { AddToCartPopup };
