import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { makeTr } from "../../utils/tr.js";
import { PRODUCT_PRICE_FIELDS, validateProductPrices } from "../../utils/productPrices.js";

export function ProductPricesModal({ product, onSave, onClose, t }) {
  const tr = makeTr(t);
  const [values, setValues] = useState(() => Object.fromEntries(
    PRODUCT_PRICE_FIELDS.map((field) => [field, String(product[field] ?? 0)])
  ));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [saving, onClose]);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    try {
      validateProductPrices(values);
    } catch {
      setError(tr("invalidPrices", "Enter a valid price of zero or more for every tier."));
      return;
    }
    setSaving(true);
    try {
      await onSave(values);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("priceSaveFailed", "Could not save prices. Try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !saving && onClose()}>
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="product-prices-title" className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 max-h-[92dvh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between gap-3 items-start">
          <div>
            <h2 id="product-prices-title" className="font-bold text-gray-900">{tr("editPrices", "Edit prices")}</h2>
            <p className="text-sm text-gray-500">{product.name}</p>
          </div>
          <button type="button" disabled={saving} onClick={onClose} aria-label={tr("close", "Close")} className="p-2 rounded-xl hover:bg-gray-100"><X size={18} /></button>
        </div>
        <p className="text-xs text-gray-500">{tr("priceSaveHint", "Updates product prices and the current cart. Saved receipts keep their original prices.")}</p>
        {[{ suffix: "Price", label: product.unit || tr("piece", "Piece") }, { suffix: "CottonPrice", label: product.subUnit || tr("cotton", "Cotton") }].map(({ suffix, label }) => (
          <fieldset key={suffix} className="border border-gray-200 rounded-xl p-3 space-y-3">
            <legend className="px-1 font-bold text-sm text-gray-700">{label} · PKR</legend>
            {["standard", "premium", "gold"].map((tier) => {
              const field = `${tier}${suffix}`;
              return (
                <label key={field} className="flex items-center justify-between gap-3 text-sm font-semibold text-gray-600">
                  <span>{tr(tier, tier[0].toUpperCase() + tier.slice(1))}</span>
                  <input aria-label={`${label} ${tier}`} type="number" min="0" step="any" required disabled={saving} value={values[field]} onChange={(e) => setValues((prev) => ({ ...prev, [field]: e.target.value }))} dir="ltr" className="w-36 rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-400/50" />
                </label>
              );
            })}
          </fieldset>
        ))}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={saving} className="w-full h-12 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-bold flex items-center justify-center gap-2">
          {saving && <Loader2 size={17} className="animate-spin" />}{tr("savePrices", "Save prices")}
        </button>
      </form>
    </div>
  );
}
