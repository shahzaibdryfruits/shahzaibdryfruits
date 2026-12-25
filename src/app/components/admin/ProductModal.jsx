import { useTranslation } from "react-i18next";
import { actualCost } from "../../utils/finance.js";
import { useState, useEffect } from "react";
import { ChevronDown, AlertCircle, Loader2, ArrowLeft, Tag, Hash, Scale, Wallet } from "lucide-react";
import { measureKind } from "../../utils/saleHelpers.js";
import { HistoryList, PurchaseEntryForm } from "../common/PurchaseHistory.jsx";
import { addPurchase, makePurchaseEntry, normalizePurchases, removePurchase, updatePurchase } from "../../utils/purchases.js";

// Suggestions only — the unit is a free-text field, so anything can be typed
// (including Urdu). These are offered because consistent spelling is what lets
// the printed receipt pick up its Urdu translation.
const UNIT_SUGGESTIONS = ["Kg", "Gram", "Liter", "Milliliter", "Piece", "Bag", "Bottle", "Cotton", "Carton", "Pack", "Dozen"];

// Content base units a package can hold (used to print e.g. "2 bags of 25kg").
const BASE_UNIT_OPTIONS = ["kg", "g", "liter", "ml", "pcs"];

// Weight/volume units describe their content directly, so their base IS the
// unit. Everything else is a countable package (Bag/Bottle/…) wrapping a
// content amount in a base the user picks.
const MEASURE_BASE = { kg: "kg", g: "g", l: "liter", ml: "ml" };
const COUNTABLE_BASE_PCS = ["piece", "pieces", "pcs", "pc", "pack", "packs", "dozen", "dozens", "عدد", "درجن"];

function isMeasureUnit(unit) { return Boolean(measureKind(unit)); }

function defaultBaseForUnit(unit) {
  const kind = measureKind(unit);
  if (kind) return MEASURE_BASE[kind];
  const key = String(unit || "").trim().toLowerCase();
  if (COUNTABLE_BASE_PCS.includes(key)) return "pcs";
  return "kg"; // Bag / Bottle / Cotton / Carton default to weight
}

// Drives the "unit value" field below the unit input. `decimal` allows
// fractional input (weight/volume); otherwise it's a whole count. Derived from
// the measure kind rather than a lookup table, so a hand-typed unit still gets
// a sensible label instead of a generic one.
function unitConfig(unit) {
  switch (measureKind(unit)) {
    case "kg": return { label: "Weight per item (kg)", placeholder: "e.g. 1 or 0.5", decimal: true, suffix: "kg" };
    case "g": return { label: "Weight per item (grams)", placeholder: "e.g. 500", decimal: true, suffix: "g" };
    case "l": return { label: "Volume per item (liters)", placeholder: "e.g. 1.5", decimal: true, suffix: "L" };
    case "ml": return { label: "Volume per item (ml)", placeholder: "e.g. 250", decimal: true, suffix: "ml" };
    default: {
      const name = String(unit || "").trim();
      return {
        label: name ? `Content per ${name.toLowerCase()}` : "Content per unit",
        placeholder: "e.g. 25",
        decimal: true,
        suffix: ""
      };
    }
  }
}

const emptyForm = (initialName = "") => ({
  name: initialName, category: "", flavor: "", companyName: "", contactNumber: "", unit: "Kg",
  unitValue: "", baseUnit: "kg",
  itemQuantity: "",
  subUnit: "Cotton", cottonUnitValue: "", cottonBaseUnit: "kg",
  cottonQuantity: "",
  actualPrice: "", actualCottonPrice: "",
  goldPrice: "", premiumPrice: "", standardPrice: "",
  goldCottonPrice: "", premiumCottonPrice: "", standardCottonPrice: "",
  purchases: [],
});

// ── Validation ─────────────────────────────────
function validate(form) {
  const errs = {};
  if (!form.name.trim()) errs.name = "Required";
  if (form.contactNumber.trim() && !/^[0-9+\-\s()]{7,15}$/.test(form.contactNumber.trim()))
    errs.contactNumber = "Invalid number";
  // Unit size is optional (a plain single-piece product needs no content size).
  // Only validate it when the shopkeeper actually enters a value.
  if (form.unitValue !== "" && (isNaN(Number(form.unitValue)) || Number(form.unitValue) < 0))
    errs.unitValue = "Must be ≥ 0";
  else if (form.unitValue !== "" && !unitConfig(form.unit).decimal && !Number.isInteger(Number(form.unitValue)))
    errs.unitValue = "Whole number only";
  if (form.itemQuantity !== "" && (isNaN(Number(form.itemQuantity)) || Number(form.itemQuantity) < 0))
    errs.itemQuantity = "Must be ≥ 0";
  if (form.cottonQuantity !== "" && (isNaN(Number(form.cottonQuantity)) || Number(form.cottonQuantity) < 0))
    errs.cottonQuantity = "Must be ≥ 0";
  ["goldPrice", "premiumPrice", "standardPrice", "goldCottonPrice", "premiumCottonPrice", "standardCottonPrice"].forEach(k => {
    if (form[k] !== "" && Number(form[k]) < 0) errs[k] = "Must be ≥ 0";
  });
  ["actualPrice", "actualCottonPrice"].forEach(k => {
    if (form[k] !== "" && actualCost(form[k]) === null) errs[k] = "Enter a valid cost of zero or more";
  });
  return errs;
}

// ── Form Field ─────────────────────────────────
function Field({ label, error, children }) {
  return (
    <div>
      <label className="block text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-1.5">{label}</label>
      {children}
      {error && <p className="mt-1.5 text-xs text-red-500 flex items-center gap-1"><AlertCircle size={11} />{error}</p>}
    </div>
  );
}

function Inp({ error, ...props }) {
  return (
    <input
      {...props}
      className={`w-full px-3.5 py-2.5 text-sm rounded-xl border bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500 transition-all placeholder:text-gray-300 ${error ? "border-red-300 bg-red-50/30" : "border-gray-200"}`}
    />
  );
}

// ── Tier configurations ─────────────────────────
const TIERS = [
  { key: "gold",     label: "Gold",     dot: "bg-amber-400",  pill: "bg-amber-100 text-amber-700 border-amber-200/80" },
  { key: "premium",  label: "Premium",  dot: "bg-blue-400",   pill: "bg-blue-50 text-blue-700 border-blue-200/80" },
  { key: "standard", label: "Standard", dot: "bg-emerald-400",pill: "bg-emerald-50 text-emerald-700 border-emerald-200/80" },
];

// ── Elegant price tier row for the form ────────
function PriceTierRow({ tier, value, onChange, error }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold tracking-wide ${tier.pill}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${tier.dot}`} />
        {tier.label}
      </span>
      <div className="relative flex-1">
        <span className="absolute start-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gray-300 pointer-events-none select-none">PKR</span>
        <input
          type="number" min="0" placeholder="—" value={value}
          onChange={e => onChange(e.target.value)}
          className={`w-full ps-10 pe-3 py-2.5 text-sm font-semibold rounded-xl border bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500 transition-all ${error ? "border-red-300" : "border-gray-200"}`}
        />
      </div>
      {error && <AlertCircle size={13} className="text-red-400 shrink-0" />}
    </div>
  );
}

// ── Unit fields for the two stock buckets (rendered inside PricingSection) ──
function PrimaryUnitFields({ form, set, setForm, errs }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Unit">
          <Inp
            list="product-unit-suggestions"
            placeholder="e.g. Kg, Bag, Bottle"
            value={form.unit}
            onChange={e => {
              const u = e.target.value;
              // Re-derive the content base as the unit is typed, but only while
              // it reads as a weight/volume — otherwise a base the user picked
              // by hand would be overwritten on every keystroke.
              setForm(f => ({ ...f, unit: u, baseUnit: isMeasureUnit(u) ? defaultBaseForUnit(u) : (f.baseUnit || defaultBaseForUnit(u)) }));
            }}
          />
          <datalist id="product-unit-suggestions">
            {UNIT_SUGGESTIONS.map(u => <option key={u} value={u} />)}
          </datalist>
        </Field>
        <Field label={`${unitConfig(form.unit).label} (optional)`} error={errs.unitValue}>
          <div className="relative">
            <Inp
              type="number" min="0"
              step={unitConfig(form.unit).decimal ? "any" : "1"}
              placeholder={unitConfig(form.unit).placeholder}
              value={form.unitValue}
              onChange={e => set("unitValue", e.target.value)}
              error={errs.unitValue}
            />
            {unitConfig(form.unit).suffix && (
              <span className="absolute end-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gray-300 pointer-events-none select-none">
                {unitConfig(form.unit).suffix}
              </span>
            )}
          </div>
        </Field>
      </div>
      {/* The typed unit decides whether the POS offers "By Weight / By Price"
          for this product. That used to be implied by picking Kg from a list;
          with free text it has to be stated, or a typo silently costs the
          shopkeeper the ability to sell 250 g of something. */}
      {form.unit.trim() !== "" && (
        isMeasureUnit(form.unit) ? (
          <p className="flex items-start gap-1.5 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-2">
            <Scale size={13} className="flex-shrink-0 mt-px" />
            <span>Sold by weight — the counter can bill any amount of this (e.g. 250 g, or PKR 500 worth).</span>
          </p>
        ) : (
          <p className="flex items-start gap-1.5 text-[11px] text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-2">
            <Scale size={13} className="flex-shrink-0 mt-px text-gray-400" />
            <span>Sold as whole units. Type <b className="text-gray-700">Kg</b>, <b className="text-gray-700">Gram</b>, <b className="text-gray-700">Liter</b> or <b className="text-gray-700">Milliliter</b> to sell this by weight instead.</span>
          </p>
        )
      )}

      {!isMeasureUnit(form.unit) && (
        <Field label={form.unit.trim() ? `What does one ${form.unit.trim().toLowerCase()} contain?` : "What does one unit contain?"}>
          <div className="relative">
            <select
              value={form.baseUnit}
              onChange={e => set("baseUnit", e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500 appearance-none cursor-pointer"
            >
              {BASE_UNIT_OPTIONS.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <ChevronDown size={14} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>
          <p className="mt-1 text-[11px] text-gray-400">
            Prints as: <span className="font-semibold text-gray-600">{`1 ${form.unit.trim() || "unit"} of ${form.unitValue || "?"}${form.baseUnit === "liter" || form.baseUnit === "pcs" ? " " : ""}${form.baseUnit}`}</span>
          </p>
        </Field>
      )}
    </div>
  );
}

function SecondaryUnitFields({ form, set }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <Field label="Unit name">
        <Inp placeholder="e.g. Cotton" value={form.subUnit} onChange={e => set("subUnit", e.target.value)} />
      </Field>
      <Field label="Content size">
        <Inp type="number" min="0" step="any" placeholder="e.g. 25" value={form.cottonUnitValue} onChange={e => set("cottonUnitValue", e.target.value)} />
      </Field>
      <Field label="Base">
        <div className="relative">
          <select
            value={form.cottonBaseUnit}
            onChange={e => set("cottonBaseUnit", e.target.value)}
            className="w-full px-3 py-2.5 text-sm rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400/50 appearance-none cursor-pointer"
          >
            {BASE_UNIT_OPTIONS.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <ChevronDown size={14} className="absolute end-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
        </div>
      </Field>
    </div>
  );
}

// ── Elegant Pricing Section (form) ─────────────
// A self-contained "stock form": its own unit fields (topContent), a quantity,
// and the three tier prices. Everything is optional — the shopkeeper fills only
// the buckets they actually stock (e.g. just pieces, or pieces + cotton).
function PricingSection({ title, hint, icon, accentClasses, quantityLabel, quantityValue, onQuantityChange, quantityError, pricePrefix, priceUnit, topContent, form, setField, errs }) {
  const { t } = useTranslation("finance");
  const costField = pricePrefix === "CottonPrice" ? "actualCottonPrice" : "actualPrice";
  const cost = actualCost(form[costField]);
  return (
    <div className={`rounded-2xl border overflow-hidden ${accentClasses.border} bg-white`}>
      <div className={`flex items-center justify-between px-4 py-3 ${accentClasses.header}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-base leading-none select-none">{icon}</span>
          <div className="min-w-0">
            <span className={`text-[13px] font-bold ${accentClasses.title}`}>{title}</span>
            {hint && <p className="text-[10px] text-gray-400 font-medium leading-tight">{hint}</p>}
          </div>
        </div>
        <div className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 bg-white/80 flex-shrink-0 ${quantityError ? "border-red-300" : accentClasses.qtyBorder}`}>
          <Hash size={11} className="text-gray-400" strokeWidth={2.5} />
          <input
            type="number" min="0" placeholder={quantityLabel || "Qty"}
            value={quantityValue}
            onChange={e => onQuantityChange(e.target.value)}
            className="w-16 text-xs font-bold text-center bg-transparent border-none outline-none placeholder:text-gray-300"
          />
        </div>
      </div>
      {quantityError && (
        <p className="px-4 pt-2 pb-0 text-xs text-red-500 flex items-center gap-1">
          <AlertCircle size={11} />{quantityError}
        </p>
      )}
      <div className="px-4 py-3 space-y-3">
        {topContent}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-1.5">
          <label htmlFor={costField} className="block text-xs font-bold text-emerald-900">{t("actualRate")} · PKR / {priceUnit || "unit"}</label>
          <Inp id={costField} type="number" min="0" step="any" placeholder={t("costPlaceholder")} value={form[costField]} onChange={e => setField(costField, e.target.value)} error={errs[costField]} />
          <p className="text-[11px] text-emerald-800">{t("costHelp")}</p>
          {errs[costField] && <p className="text-xs text-red-600">{errs[costField]}</p>}
          {cost !== null && <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1">{TIERS.map(tier => {
            const sell = Number(form[`${tier.key}${pricePrefix}`]);
            if (form[`${tier.key}${pricePrefix}`] === "" || !Number.isFinite(sell)) return null;
            const profit = sell - cost;
            return <span key={tier.key} className={`text-[11px] font-semibold ${profit < 0 ? "text-red-600" : "text-emerald-700"}`}>{tier.label}: {profit >= 0 ? "+" : "−"}PKR {Math.abs(profit).toLocaleString(undefined, { maximumFractionDigits: 2 })} {t("profitPerUnit")}</span>;
          })}</div>}
        </div>
        <div className="space-y-2">
          {/* Spelling out the unit matters: for a Kg product this price IS the
              per-kg rate the POS multiplies a weighed amount by, and staff were
              entering it without knowing that. */}
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
            Prices (optional){priceUnit ? <span className="text-emerald-600"> — PKR per {priceUnit}</span> : null}
          </p>
          {TIERS.map(t => (
            <PriceTierRow
              key={t.key}
              tier={t}
              value={form[`${t.key}${pricePrefix}`]}
              onChange={v => setField(`${t.key}${pricePrefix}`, v)}
              error={errs[`${t.key}${pricePrefix}`]}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Bottom Sheet Form ──────────────────────────
function ProductModal({ open, onClose, editingProduct, onSave, saving, initialName = "" }) {
  const { t: pt } = useTranslation("products");
  const [form, setForm] = useState(() => emptyForm(initialName));
  const [errs, setErrs] = useState({});
  // Deletions are reported separately from the list, because the save merges
  // against the live product — without this, removing an entry here would be
  // undone by that merge.
  const [removedPurchaseIds, setRemovedPurchaseIds] = useState([]);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setForm({
        actualPrice: editingProduct.actualPrice ?? "",
        actualCottonPrice: editingProduct.actualCottonPrice ?? "",
        name: editingProduct.name || editingProduct.productName || "",
        category: editingProduct.category || "",
        flavor: editingProduct.flavor || "",
        companyName: editingProduct.companyName || "",
        contactNumber: editingProduct.contactNumber || "",
        unit: editingProduct.unit || "Kg",
        unitValue: editingProduct.unitValue != null ? String(editingProduct.unitValue) : "",
        baseUnit: editingProduct.baseUnit || defaultBaseForUnit(editingProduct.unit || "Kg"),
        // Prefer the canonical `stock` (kept in sync with POS sales) when present
        itemQuantity: editingProduct.stock != null
          ? String(editingProduct.stock)
          : editingProduct.itemQuantity != null ? String(editingProduct.itemQuantity) : "",
        subUnit: editingProduct.subUnit || "Cotton",
        cottonUnitValue: editingProduct.cottonUnitValue != null ? String(editingProduct.cottonUnitValue) : "",
        cottonBaseUnit: editingProduct.cottonBaseUnit || "kg",
        cottonQuantity: editingProduct.cottonQuantity != null ? String(editingProduct.cottonQuantity) : "",
        goldPrice: editingProduct.goldPrice != null ? String(editingProduct.goldPrice) : "",
        premiumPrice: editingProduct.premiumPrice != null ? String(editingProduct.premiumPrice) : "",
        standardPrice: editingProduct.standardPrice != null ? String(editingProduct.standardPrice) : "",
        goldCottonPrice: editingProduct.goldCottonPrice != null ? String(editingProduct.goldCottonPrice) : "",
        premiumCottonPrice: editingProduct.premiumCottonPrice != null ? String(editingProduct.premiumCottonPrice) : "",
        standardCottonPrice: editingProduct.standardCottonPrice != null ? String(editingProduct.standardCottonPrice) : "",
        purchases: normalizePurchases(editingProduct.purchases),
      });
    } else {
      setForm(emptyForm(initialName));
    }
    setErrs({});
    setRemovedPurchaseIds([]);
  }, [open, editingProduct, initialName]);

  const set = (key, val) => setForm(f => ({ ...f, [key]: val }));

  const handleSubmit = () => {
    const e = validate(form);
    setErrs(e);
    if (Object.keys(e).length) return;
    onSave({
      actualPrice: actualCost(form.actualPrice),
      actualCottonPrice: actualCost(form.actualCottonPrice),
      name: form.name.trim(), productName: form.name.trim(),
      category: form.category.trim(), flavor: form.flavor.trim(),
      companyName: form.companyName.trim(), contactNumber: form.contactNumber.trim(),
      // Trimmed because it's hand-typed now — a stray space would break the
      // alias match that decides weigh-by-price, and print with a gap.
      unit: form.unit.trim(),
      unitValue: form.unitValue !== "" ? Number(form.unitValue) : 0,
      baseUnit: isMeasureUnit(form.unit) ? defaultBaseForUnit(form.unit) : (form.baseUnit || "kg"),
      itemQuantity: form.itemQuantity !== "" ? Number(form.itemQuantity) : 0,
      // Canonical stock field the POS/inventory read and decrement on sale
      stock: form.itemQuantity !== "" ? Number(form.itemQuantity) : 0,
      subUnit: form.subUnit.trim() || "Cotton",
      cottonUnitValue: form.cottonUnitValue !== "" ? Number(form.cottonUnitValue) : 0,
      cottonBaseUnit: form.cottonBaseUnit || "kg",
      cottonQuantity: form.cottonQuantity !== "" ? Number(form.cottonQuantity) : 0,
      goldPrice: form.goldPrice !== "" ? Number(form.goldPrice) : 0,
      premiumPrice: form.premiumPrice !== "" ? Number(form.premiumPrice) : 0,
      standardPrice: form.standardPrice !== "" ? Number(form.standardPrice) : 0,
      goldCottonPrice: form.goldCottonPrice !== "" ? Number(form.goldCottonPrice) : 0,
      premiumCottonPrice: form.premiumCottonPrice !== "" ? Number(form.premiumCottonPrice) : 0,
      standardCottonPrice: form.standardCottonPrice !== "" ? Number(form.standardCottonPrice) : 0,
      // Written as the whole list: this form is the one place the history can
      // be corrected, so it owns the array. The till only ever appends.
      purchases: normalizePurchases(form.purchases),
      purchasesRemovedIds: removedPurchaseIds,
    });
  };

  if (!open) return null;

  const itemAccent = {
    border: "border-amber-200/70",
    header: "bg-amber-50/60",
    title: "text-amber-800",
    qtyBorder: "border-amber-200",
  };
  const cottonAccent = {
    border: "border-sky-200/70",
    header: "bg-sky-50/60",
    title: "text-sky-800",
    qtyBorder: "border-sky-200",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-gray-50 w-full sm:max-w-lg sm:mb-6 sm:rounded-2xl rounded-t-2xl shadow-2xl max-h-[92dvh] flex flex-col">
        <div className="flex justify-center pt-3 pb-1 sm:hidden shrink-0">
          <div className="w-8 h-1 bg-gray-300 rounded-full" />
        </div>
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-gray-200/80 shrink-0 bg-white sm:rounded-t-2xl">
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-xl text-gray-400 transition-colors">
            <ArrowLeft size={18} />
          </button>
          <h2 className="text-[15px] font-bold text-gray-900 flex-1">
            {editingProduct ? "Edit Product" : "New Product"}
          </h2>
        </div>
        <div className="overflow-y-auto flex-1 px-4 py-4 space-y-3">
          <div className="rounded-2xl border border-gray-200/80 bg-white overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
              <Tag size={14} className="text-gray-400" />
              <span className="text-[13px] font-bold text-gray-600">Item Details</span>
            </div>
            <div className="px-4 py-4 space-y-3">
              <Field label="Product Name *" error={errs.name}>
                <Inp placeholder="e.g. Organic Green Tea" value={form.name} onChange={e => set("name", e.target.value)} error={errs.name} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={pt("categoryOptional")}>
                  <Inp aria-label={pt("categoryOptional")} placeholder={pt("categoryPlaceholder")} value={form.category} onChange={e => set("category", e.target.value)} />
                </Field>
                <Field label="Flavor">
                  <Inp placeholder="Mint" value={form.flavor} onChange={e => set("flavor", e.target.value)} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Company">
                  <Inp placeholder="Nestlé" value={form.companyName} onChange={e => set("companyName", e.target.value)} />
                </Field>
                <Field label="Contact" error={errs.contactNumber}>
                  <Inp placeholder="+92 300…" value={form.contactNumber} onChange={e => set("contactNumber", e.target.value)} error={errs.contactNumber} />
                </Field>
              </div>
            </div>
          </div>

          {/* Two independent stock buckets — fill only what you actually have.
              e.g. 200 pieces AND/OR 200 cotton; each has its own unit + prices. */}
          <div className="flex items-center gap-2 px-1">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">Stock &amp; Pricing</span>
            <span className="text-[10px] text-gray-400">— fill any one or both</span>
          </div>
          <PricingSection
            title="Per-Unit Stock"
            hint="Pieces / Kg / Liter — sold one at a time"
            accentClasses={itemAccent}
            quantityLabel="Qty"
            quantityValue={form.itemQuantity}
            onQuantityChange={v => set("itemQuantity", v)}
            quantityError={errs.itemQuantity}
            pricePrefix="Price"
            priceUnit={form.unit}
            topContent={<PrimaryUnitFields form={form} set={set} setForm={setForm} errs={errs} />}
            form={form}
            setField={set}
            errs={errs}
          />
          <PricingSection
            title="Bulk Stock"
            hint="Cotton / Bag / Carton — optional"
            accentClasses={cottonAccent}
            quantityLabel="Qty"
            quantityValue={form.cottonQuantity}
            onQuantityChange={v => set("cottonQuantity", v)}
            quantityError={errs.cottonQuantity}
            pricePrefix="CottonPrice"
            priceUnit={form.subUnit}
            topContent={<SecondaryUnitFields form={form} set={set} />}
            form={form}
            setField={set}
            errs={errs}
          />

          {/* Cost history. Separate from the selling prices above because it
              answers a different question — what the shop paid, and when — and
              because it accumulates: every restock at a new rate is a new row,
              not an overwrite of the last one. */}
          <div className="rounded-2xl border border-gray-200/80 bg-white overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
              <Wallet size={14} className="text-gray-400" />
              <span className="text-[13px] font-bold text-gray-600">Purchase Cost</span>
              <span className="text-[10px] text-gray-400 font-medium">— what you paid</span>
            </div>
            <div className="px-4 py-3 space-y-2">
              <PurchaseEntryForm
                unit={form.unit.trim()}
                onAdd={({ rate, date, unit }) =>
                  setForm((f) => ({
                    ...f,
                    purchases: addPurchase(f.purchases, makePurchaseEntry({ rate, date, unit }))
                  }))
                }
              />
              <HistoryList
                purchases={form.purchases}
                onSave={(id, patch) =>
                  setForm((f) => ({ ...f, purchases: updatePurchase(f.purchases, id, patch) }))
                }
                onRemove={(id) => {
                  setForm((f) => ({ ...f, purchases: removePurchase(f.purchases, id) }));
                  setRemovedPurchaseIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
                }}
                emptyHint="Purchase history is a reference log. Set the actual rates above for stock valuation and future sales."
              />
            </div>
          </div>

          <div className="h-1" />
        </div>
        <div className="flex gap-2.5 px-4 py-3.5 border-t border-gray-200/80 shrink-0 bg-white sm:rounded-b-2xl">
          <button onClick={onClose} className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-500 hover:bg-gray-50 text-sm transition-colors">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={saving}
            className="flex-[2] py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
          >
            {saving ? <><Loader2 size={15} className="animate-spin" />Saving…</> : editingProduct ? "Update Product" : "Save Product"}
          </button>
        </div>
      </div>
    </div>
  );
}

export { ProductModal };
