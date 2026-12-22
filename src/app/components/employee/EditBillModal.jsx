import { TransferBillModal } from "./TransferBillModal.jsx";
import { WhatsAppReceiptConsent } from "../common/WhatsAppReceiptConsent.jsx";
import { useMemo, useState } from "react";
import { useApp } from "../../context/AppContext.jsx";
import { Search, Plus, Trash2, X, AlertTriangle, Loader2 } from "lucide-react";
import { AddToCartPopup } from "./AddToCartPopup.jsx";
import { RemainingItemsEditor } from "./RemainingItemsEditor.jsx";
import { normalizeRemainingItems } from "../../utils/remainingItems.js";
import { ExpensesEditor, expensesFromReceipt, normalizeExpenses } from "./ExpensesEditor.jsx";
import { getPrice, kindStock, KIND_LABEL, CAT_CONFIG, formatQty } from "../../utils/saleHelpers.js";

const money = (value) => (Number(value) || 0).toLocaleString();

// Same tiered ranking the POS search uses, so finding a product to add to a
// bill behaves exactly like finding one to sell.
function matchScore(product, tokens) {
  const name = (product.name || "").toLowerCase();
  const words = name.split(/\s+/).filter(Boolean);
  const secondary = [product.company, product.category, product.flavor].filter(Boolean).join(" ").toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (name.startsWith(token)) score += 0;
    else if (words.some((word) => word.startsWith(token))) score += 1;
    else if (name.includes(token)) score += 3;
    else if (secondary.includes(token)) score += 6;
    else return null;
  }
  return score;
}

// `onSaved` receives the amended bill so a caller already displaying it (the
// POS print view, for one) can re-render with the corrected figures instead of
// the pre-edit copy it captured at checkout.
function EditBillModal({ receipt, onClose, onSaved }) {
  const { language, products, editReceipt, showSuccess, showError, setProductUnitPrice } = useApp();

  const [transferring, setTransferring] = useState(false);
  const [lines, setLines] = useState(() =>
    (receipt.items || []).map((item, index) => ({
      ...item,
      // Weighed lines can carry a repeating-decimal qty (e.g. 0.08210526315789474
      // Kg) — round it once on load so the editor opens with a clean number.
      qty: item.measureLabel != null ? formatQty(item.qty) : item.qty,
      _key: `${item.productId}-${index}`
    }))
  );
  const [discount, setDiscount] = useState(String(receipt.discount || 0));
  const [paid, setPaid] = useState(String(receipt.paid || 0));
  // Extra charges are correctable here too — a mis-keyed "Fuel 2000" was
  // previously only fixable by voiding the whole bill.
  const [expenses, setExpenses] = useState(() => expensesFromReceipt(receipt));
  const [remainingItems, setRemainingItems] = useState(() => receipt.remainingItems || []);
  const [reason, setReason] = useState("");
  const [whatsappConsentPhone, setWhatsappConsentPhone] = useState(receipt.whatsappConsentPhone || "");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  // Opens the same sale-type / pricing-tier / by-weight popup used at
  // checkout, so correcting a bill offers the exact same options as ringing
  // one up in the first place.
  const [popupProduct, setPopupProduct] = useState(null);

  const results = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return products
      .map((product) => ({ product, score: matchScore(product, tokens) }))
      .filter((entry) => entry.score !== null)
      .sort((a, b) => a.score - b.score || a.product.name.localeCompare(b.product.name))
      .slice(0, 6)
      .map((entry) => entry.product);
  }, [products, query]);

  // Mirrors the recomputation in editReceipt(). previousBalance, tax and any
  // borrow deduction are historical facts about the moment the bill was issued
  // and stay fixed; items, discount and expenses are what an edit can change.
  const totals = useMemo(() => {
    const subtotal = lines.reduce((sum, line) => sum + Number(line.price || 0) * Number(line.qty || 0), 0);
    const disc = Number(discount) || 0;
    const expenseItems = normalizeExpenses(expenses);
    const expenseVal = expenseItems.reduce((sum, row) => sum + row.amount, 0);
    const previousBalance = Number(receipt.previousBalance) || 0;
    const total =
      Math.max(0, subtotal - disc + (Number(receipt.tax) || 0)) + expenseVal + previousBalance;
    const effectivePaid = (Number(paid) || 0) + (Number(receipt.borrowDeduction) || 0);
    return {
      subtotal,
      expenseItems,
      total,
      remaining: Math.max(0, total - effectivePaid),
      change: Math.max(0, effectivePaid - total)
    };
  }, [lines, discount, paid, expenses, receipt]);

  const totalDelta = totals.total - (Number(receipt.total) || 0);

  const setQty = (key, value) =>
    setLines((prev) => prev.map((line) => (line._key === key ? { ...line, qty: value } : line)));

  const removeLine = (key) => setLines((prev) => prev.filter((line) => line._key !== key));

  // Mirrors how processSale() shapes a cart line into a receipt item, so a
  // line added here looks and prints exactly like one added at checkout.
  const addLine = (product, category, quantity, kind, opts = {}) => {
    const isCotton = kind === "cotton";
    const unitLabel = isCotton ? (product.subUnit || "Cotton") : (product.unit || "");
    const price = opts.manualUnitPrice != null ? Number(opts.manualUnitPrice) : getPrice(product, category, kind);
    setLines((prev) => [
      ...prev,
      {
        _key: `${product.id}-${Date.now()}`,
        productId: product.id,
        name: product.name,
        qty: Number(quantity) || 0,
        price,
        category: category || "standard",
        kind: isCotton ? "cotton" : "piece",
        unitLabel,
        unitValue: isCotton ? product.cottonUnitValue : product.unitValue,
        baseUnit: isCotton ? product.cottonBaseUnit : product.baseUnit,
        unit: unitLabel,
        ...(opts.measureLabel ? { measureLabel: opts.measureLabel } : {})
      }
    ]);
    setQuery("");
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await editReceipt(receipt.id, {
        items: lines.map(({ _key, ...line }) => ({ ...line, qty: Number(line.qty) || 0 })),
        discount: Number(discount) || 0,
        expenses: totals.expenseItems,
        remainingItems: normalizeRemainingItems(remainingItems),
        paid: Number(paid) || 0,
        reason,
        whatsappConsentPhone
      });
      showSuccess?.("Bill updated");
      onSaved?.(updated);
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not update the bill.";
      setError(message);
      showError?.(message);
    } finally {
      setSaving(false);
    }
  };

  const hasReturns = Number(receipt.returnTotal) > 0;

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !saving && onClose()} />
      <div className="relative w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Drag handle — signals the sheet is dismissable on touch */}
        <div className="flex justify-center pt-3 pb-1 sm:hidden flex-shrink-0">
          <div className="w-10 h-1 bg-gray-200 rounded-full" />
        </div>
        <div className="px-4 sm:px-6 pt-3 sm:pt-5 pb-3 sm:pb-4 border-b border-gray-100 flex items-start justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold text-emerald-600 uppercase tracking-widest mb-0.5">Edit Bill</p>
            <h3 className="text-base sm:text-lg font-bold text-gray-900 leading-tight">
              {receipt.billNumber != null ? `Bill #${receipt.billNumber}` : receipt.id.slice(0, 8)}
            </h3>
            <p className="text-xs text-gray-400 mt-0.5 truncate">
              {receipt.customerName} · {receipt.date}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={saving}
            className="w-9 h-9 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center justify-center flex-shrink-0 text-gray-500 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5">
          {hasReturns && (
            <div className="flex gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <AlertTriangle size={16} className="text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-amber-800">
                This bill already has returns against it, so it can't be edited. Process another return instead.
              </p>
            </div>
          )}

          <WhatsAppReceiptConsent phone={receipt.customerPhone} phone2={receipt.customerPhone2} consentPhone={whatsappConsentPhone} onChange={setWhatsappConsentPhone} />

          {/* Line items */}
          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">Items</p>
            <div className="space-y-2">
              {lines.length === 0 && (
                <p className="text-sm text-gray-400 py-3 text-center">
                  No items left — add at least one, or delete the bill instead.
                </p>
              )}
              {lines.map((line) => {
                const cfg = CAT_CONFIG[line.category] || CAT_CONFIG.standard;
                return (
                <div key={line._key} className="bg-gray-50 rounded-xl p-3 space-y-2.5">
                  {/* Identity row — gets the full width so long Urdu names stay readable */}
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-800 truncate">
                        {line.name}
                        <span className="ms-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1.5 py-0.5">{KIND_LABEL[line.kind] || line.kind}</span>
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5 truncate">
                        <span className={`font-semibold ${cfg.color}`}>{cfg.label}</span>
                        {" · "}{line.measureLabel ? `${line.measureLabel} · PKR ${money(line.price)}` : `PKR ${money(line.price)} · ${line.unitLabel || line.kind}`}
                      </p>
                    </div>
                    <button
                      onClick={() => removeLine(line._key)}
                      className="w-9 h-9 -mt-0.5 -me-1 text-red-500 hover:bg-red-50 rounded-lg flex-shrink-0 flex items-center justify-center transition-colors"
                      title="Remove item"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  {/* Quantity + line total — a full-size touch target on its own row */}
                  <div className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 min-w-0">
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest flex-shrink-0">Qty</span>
                      <input
                        type="number" min="0" step="any" dir="ltr" inputMode="decimal"
                        value={line.qty}
                        onChange={(e) => setQty(line._key, e.target.value)}
                        className="w-24 px-3 py-2.5 border border-gray-200 rounded-lg text-sm font-semibold text-center bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500"
                      />
                    </label>
                    <span className="text-sm font-bold text-gray-900 tabular-nums text-end" dir="ltr">
                      PKR {money(Number(line.price) * Number(line.qty || 0))}
                    </span>
                  </div>
                </div>
                );
              })}
            </div>
          </div>

          {/* Add an item — opens the same sale-type / pricing-tier / by-weight
              popup used at checkout, instead of always adding 1 standard piece. */}
          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">Add Item</p>
            <div className="relative">
              <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search products to add…"
                className="w-full ps-9 pe-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500"
              />
            </div>
            {results.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {results.map((product) => (
                  <button
                    key={product.id}
                    onClick={() => setPopupProduct(product)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-gray-200 hover:border-emerald-300 hover:bg-emerald-50/50 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-800 truncate">{product.name}</p>
                      <p className="text-xs text-gray-400">
                        {kindStock(product, "piece")} in stock · PKR {money(getPrice(product, "standard", "piece"))}
                      </p>
                    </div>
                    <Plus size={15} className="text-emerald-600 flex-shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <button type="button" disabled={saving || hasReturns} onClick={() => setTransferring(true)} className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm font-semibold text-amber-900 disabled:opacity-40">{language === "ur" ? "یہ بل دوسرے گاہک کو منتقل کریں" : "Transfer this bill to another customer"}</button>

          {/* Extra charges — same editor the POS uses when the bill is rung up,
              so a wrong "Fuel 2000" is a correction rather than a void. */}
          <ExpensesEditor expenses={expenses} setExpenses={setExpenses} />
          <RemainingItemsEditor items={remainingItems} setItems={setRemainingItems} />

          {/* Money */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Discount (PKR)</p>
              <input
                type="number" min="0" step="any" dir="ltr" inputMode="decimal" value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500"
              />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Paid (PKR)</p>
              <input
                type="number" min="0" step="any" dir="ltr" inputMode="decimal" value={paid}
                onChange={(e) => setPaid(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Totals */}
          <div className="bg-gray-50 rounded-2xl p-4 space-y-1.5 text-sm">
            <div className="flex justify-between text-gray-500 gap-3">
              <span>Subtotal</span>
              <span className="tabular-nums">PKR {money(totals.subtotal)}</span>
            </div>
            {Number(discount) > 0 && (
              <div className="flex justify-between text-gray-500 gap-3">
                <span>Discount</span>
                <span className="tabular-nums">− PKR {money(discount)}</span>
              </div>
            )}
            {/* Itemized so the cashier can see which charge is wrong before
                scrolling back up to fix it. */}
            {totals.expenseItems.map((row, i) => (
              <div key={i} className="flex justify-between text-gray-500 gap-3">
                <span className="truncate">{row.label || "Expenses"}</span>
                <span className="tabular-nums flex-shrink-0">PKR {money(row.amount)}</span>
              </div>
            ))}
            {Number(receipt.previousBalance) > 0 && (
              <div className="flex justify-between text-gray-500 gap-3">
                <span>Previous balance</span>
                <span className="tabular-nums">PKR {money(receipt.previousBalance)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-gray-900 pt-1.5 border-t border-gray-200 gap-3">
              <span>Total</span>
              <span className="tabular-nums">PKR {money(totals.total)}</span>
            </div>
            {Math.abs(totalDelta) > 0.001 && (
              <div className={`flex justify-between text-xs font-semibold ${totalDelta > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                <span>Change from original</span>
                <span className="tabular-nums">
                  {totalDelta > 0 ? "+" : ""}
                  {money(totalDelta)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-gray-500">
              <span>Remaining (loan)</span>
              <span className="tabular-nums">PKR {money(totals.remaining)}</span>
            </div>
          </div>

          {/* Reason — required, and kept on the record */}
          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Reason for edit</p>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. wrong quantity entered"
              className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500"
            />
            <p className="text-[11px] text-gray-400 mt-1.5">
              Saved with your name and the old totals, so every correction stays traceable.
            </p>
          </div>

          {error && <p className="text-sm text-red-600 font-semibold">{error}</p>}
        </div>

        {/* Sticky action bar — the running total rides along so the corrected
            figure is confirmable without scrolling back up on a phone. */}
        <div className="px-4 sm:px-6 py-3 sm:py-4 border-t border-gray-100 flex-shrink-0 bg-white">
          <div className="flex items-center justify-between gap-3 mb-2.5 sm:hidden">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">Total</span>
            <span className="text-lg font-extrabold text-gray-900 tabular-nums" dir="ltr">PKR {money(totals.total)}</span>
          </div>
          <div className="flex gap-2.5 sm:gap-3">
            <button
              onClick={onClose}
              disabled={saving}
              className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition text-sm sm:text-base"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving || hasReturns || lines.length === 0 || !reason.trim()}
              className="flex-1 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 disabled:bg-gray-300 transition flex items-center justify-center gap-2 text-sm sm:text-base"
            >
              {saving && <Loader2 size={15} className="animate-spin" />}
              {saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </div>
      </div>

      {transferring && <TransferBillModal receipt={receipt} onClose={() => setTransferring(false)} onSaved={updated => { onSaved?.(updated); onClose(); }} />}
      {popupProduct && (
        <AddToCartPopup
          key={popupProduct.id}
          product={popupProduct}
          onClose={() => setPopupProduct(null)}
          onAdd={addLine}
          onSaveRate={(productId, rate, category) => {
            setProductUnitPrice?.(productId, rate, category)?.catch?.(() => {});
          }}
        />
      )}
    </div>
  );
}

export { EditBillModal };
