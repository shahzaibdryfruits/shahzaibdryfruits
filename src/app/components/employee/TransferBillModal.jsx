import { useMemo, useState } from "react";
import { useApp } from "../../context/AppContext.jsx";

export function TransferBillModal({ receipt, onClose, onSaved }) {
  const { customers, transferReceipt, language, showSuccess } = useApp();
  const ur = language === "ur";
  const [query, setQuery] = useState("");
  const [targetId, setTargetId] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter(customer => customer.id !== receipt.customerId && !customer.deletedAt &&
      [customer.name, customer.phone, customer.phone2, customer.id, customer.location].some(value => String(value || "").toLowerCase().includes(q))).slice(0, 30);
  }, [customers, query, receipt.customerId]);
  const target = customers.find(customer => customer.id === targetId);
  const save = async () => {
    setSaving(true); setError("");
    try {
      const updated = await transferReceipt(receipt.id, targetId, { reason, fromCustomerId: receipt.customerId });
      showSuccess?.(ur ? "بل منتقل کر دیا گیا" : "Bill transferred");
      onSaved?.(updated); onClose();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not transfer this bill."); }
    finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="transfer-title">
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-white p-5 space-y-4">
        <h3 id="transfer-title" className="text-lg font-bold">{ur ? "بل دوسرے گاہک کو منتقل کریں" : "Transfer bill to another customer"} #{receipt.billNumber ?? receipt.id}</h3>
        <p className="text-sm">{ur ? "موجودہ گاہک:" : "Current customer:"} {receipt.customerName}</p>
        <label className="block text-sm font-semibold">{ur ? "گاہک یا قرض والے گاہک کو تلاش کریں" : "Find customer or loan customer"}
          <input className="mt-1 w-full rounded-xl border p-3" value={query} onChange={e => setQuery(e.target.value)} placeholder={ur ? "نام یا فون نمبر" : "Name or phone number"} />
        </label>
        <div className="max-h-48 overflow-y-auto space-y-1">
          {candidates.map(customer => <button type="button" key={customer.id} onClick={() => setTargetId(customer.id)} aria-pressed={targetId === customer.id} className={`w-full text-start rounded-xl border p-3 text-sm ${targetId === customer.id ? "border-emerald-600 bg-emerald-50" : "border-gray-200"}`}>
            <span className="block font-bold">{customer.name}</span>
            <span>{customer.phone || customer.id} · {ur ? "قرض" : "Loan"}: PKR {Number(customer.remainingLoan || 0).toLocaleString()}</span>
          </button>)}
          {!candidates.length && <p className="text-sm text-gray-500">{ur ? "کوئی گاہک نہیں ملا" : "No matching customers"}</p>}
        </div>
        {target && <p className="text-sm font-bold text-emerald-800">{receipt.customerName} → {target.name}</p>}
        <label className="block text-sm font-semibold">{ur ? "منتقلی کی وجہ" : "Reason for transfer"}<input className="mt-1 w-full rounded-xl border p-3" value={reason} onChange={e => setReason(e.target.value)} /></label>
        <p className="text-xs text-gray-600">{ur ? "بل اور اس کی ادائیگی منتخب گاہک کو منتقل ہوگی۔ پرانا غیر متعلقہ قرض اصل گاہک کے پاس رہے گا۔ منتقلی کا ریکارڈ صرف دکان کے لیے ہے، رسید پر نہیں چھپے گا۔" : "The bill and its payment move together. Unrelated old debt stays with the original customer. Transfer history is internal and is excluded from printed and shared receipts."}</p>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={saving} onClick={onClose} className="flex-1 rounded-xl bg-gray-100 p-3 font-semibold">{ur ? "منسوخ" : "Cancel"}</button>
          <button type="button" disabled={saving || !target || !reason.trim()} onClick={save} className="flex-1 rounded-xl bg-emerald-700 p-3 font-semibold text-white disabled:opacity-40">{saving ? (ur ? "منتقل ہو رہا ہے…" : "Transferring…") : (ur ? "بل منتقل کریں" : "Transfer bill")}</button>
        </div>
      </div>
    </div>
  );
}
