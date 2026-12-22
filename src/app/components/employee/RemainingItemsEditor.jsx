import { useApp } from "../../context/AppContext.jsx";

export function RemainingItemsEditor({ items, setItems }) {
  const { language } = useApp();
  const ur = language === "ur";
  const update = (index, field, value) => setItems(previous => previous.map((row, i) => i === index ? { ...row, [field]: value } : row));
  const inputClass = "w-full min-w-0 rounded-lg border border-gray-200 px-2 py-2 text-sm";
  return (
    <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
      <h4 className="text-sm font-bold text-amber-900">{ur ? "بقایا سامان" : "Remaining items"}</h4>
      <p className="text-xs text-amber-800">{ur ? "یہ سامان دینا باقی ہے۔ قیمت اختیاری ہے؛ بل کی رقم اور اسٹاک میں شامل نہیں۔" : "Goods still to give. Optional prices are for reference; excluded from totals and stock."}</p>
      {items.map((row, i) => (
        <div key={i} className="space-y-2 rounded-lg bg-white p-2">
          <label className="block text-xs">{ur ? "سامان کا نام" : "Item name"}<input className={inputClass} value={row.name} onChange={e => update(i, "name", e.target.value)} /></label>
          <div className="grid grid-cols-3 gap-2">
            <label className="text-xs">{ur ? "تعداد" : "Quantity"}<input className={inputClass} type="number" dir="ltr" min="0.001" step="any" value={row.qty} onChange={e => update(i, "qty", e.target.value)} /></label>
            <label className="text-xs">{ur ? "اکائی" : "Unit"}<input className={inputClass} value={row.unit} onChange={e => update(i, "unit", e.target.value)} /></label>
            <label className="text-xs">{ur ? "قیمت (اختیاری)" : "Price (optional)"}<input className={inputClass} type="number" dir="ltr" min="0" step="any" placeholder="—" value={row.price ?? ""} onChange={e => update(i, "price", e.target.value)} /></label>
          </div>
          <button type="button" onClick={() => setItems(previous => previous.filter((_, index) => i !== index))} className="text-xs font-semibold text-red-700 px-2 py-2">{ur ? "ہٹائیں" : "Remove"}</button>
        </div>
      ))}
      <button type="button" disabled={items.length >= 50} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50" onClick={() => setItems(previous => [...previous, { name: "", qty: 1, unit: "", price: "" }])}>{ur ? "+ بقایا سامان شامل کریں" : "+ Add remaining item"}</button>
    </section>
  );
}
