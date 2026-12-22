import { useState } from "react";
import {
  Plus, Trash2, Pencil, Check, X, Wallet, Loader2, AlertCircle,
  TrendingUp, TrendingDown, Minus
} from "lucide-react";
import {
  formatPurchaseDate,
  formatRate,
  normalizePurchases,
  purchaseTrend,
  todayKey,
  validatePurchase
} from "../../utils/purchases.js";

// Every control is at least 44px tall. This is used one-handed at a counter,
// often by someone holding something else, so anything smaller gets mis-tapped.
const CONTROL = "h-11";
const FIELD =
  "w-full px-3 text-sm font-semibold rounded-xl border bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-500 transition-all";
const ICON_BUTTON =
  "w-10 h-10 flex items-center justify-center rounded-xl transition-colors flex-shrink-0";

function FieldLabel({ children }) {
  return (
    <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">
      {children}
    </label>
  );
}

/**
 * The one-line answer to "what did this cost me?" — latest rate, its date, and
 * how it moved against the purchase before it. Used on the till's product card
 * and inside the sheet, so the two can never disagree.
 */
function PurchaseSummary({ purchases, size = "sm" }) {
  const entries = normalizePurchases(purchases);
  const latest = entries[0];
  if (!latest) return null;
  const trend = purchaseTrend(entries);
  const TrendIcon = !trend || trend.delta === 0 ? Minus : trend.delta > 0 ? TrendingUp : TrendingDown;
  // Rising cost is the one that hurts, so it reads as the warning colour.
  const trendTone = !trend || trend.delta === 0
    ? "text-gray-400"
    : trend.delta > 0 ? "text-red-600" : "text-emerald-600";

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-semibold flex-wrap ${size === "lg" ? "text-sm" : "text-xs"}`}
      dir="ltr"
    >
      <span className="text-gray-500">Cost</span>
      <span className="text-gray-900 font-bold">PKR {formatRate(latest.rate)}</span>
      {latest.unit && <span className="text-gray-400">/ {latest.unit}</span>}
      <span className="text-gray-400">· {formatPurchaseDate(latest.date, { short: true })}</span>
      {trend && (
        <span className={`inline-flex items-center gap-0.5 ${trendTone}`}>
          <TrendIcon size={12} />
          {trend.delta !== 0 && `${trend.delta > 0 ? "+" : ""}${formatRate(Math.round(trend.delta))}`}
        </span>
      )}
    </span>
  );
}

/**
 * Rate + date, stacked so nothing can overflow a narrow phone.
 *
 * The two inputs sit side by side (they are a pair, and splitting them wastes a
 * whole row), but the action goes full-width underneath: at 320px a third
 * column pushed the row 21px past the screen edge.
 */
function PurchaseFields({ rate, date, onRate, onDate, onSubmit, autoFocus }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <FieldLabel>Rate (PKR)</FieldLabel>
        <input
          type="number"
          min="0"
          step="any"
          inputMode="decimal"
          placeholder="0"
          autoFocus={autoFocus}
          value={rate}
          onChange={(e) => onRate(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && onSubmit) { e.preventDefault(); onSubmit(); } }}
          className={`${FIELD} ${CONTROL} border-gray-200`}
        />
      </div>
      <div>
        <FieldLabel>Purchase date</FieldLabel>
        <input
          type="date"
          value={date}
          max={todayKey()}
          onChange={(e) => onDate(e.target.value)}
          className={`${FIELD} ${CONTROL} border-gray-200`}
        />
      </div>
    </div>
  );
}

function ErrorLine({ children }) {
  if (!children) return null;
  return (
    <p className="text-xs text-red-500 flex items-center gap-1 mt-1.5">
      <AlertCircle size={11} className="flex-shrink-0" />{children}
    </p>
  );
}

function PurchaseEntryForm({ unit, onAdd, busy }) {
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(todayKey());
  const [error, setError] = useState("");

  const submit = async () => {
    const problem = validatePurchase({ rate, date });
    setError(problem);
    if (problem) return;
    await onAdd({ rate: Number(rate), date, unit });
    setRate("");
    setDate(todayKey());
  };

  return (
    <div>
      <PurchaseFields
        rate={rate}
        date={date}
        onRate={(v) => { setRate(v); if (error) setError(""); }}
        onDate={(v) => { setDate(v); if (error) setError(""); }}
        onSubmit={submit}
      />
      <ErrorLine>{error}</ErrorLine>
      <button
        type="button"
        onClick={submit}
        disabled={busy}
        className={`mt-2 w-full ${CONTROL} flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-sm font-bold transition-colors`}
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
        Add purchase
      </button>
    </div>
  );
}

/**
 * One history row, in one of three states: reading, editing, or confirming a
 * delete. Delete asks first — a mis-tap on a phone would otherwise silently
 * destroy a cost record, and there is no undo for it.
 */
function PurchaseRow({ entry, isLatest, onSave, onRemove }) {
  const [mode, setMode] = useState("read");
  const [rate, setRate] = useState(String(entry.rate));
  const [date, setDate] = useState(entry.date);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const editable = Boolean(onSave || onRemove);

  const startEdit = () => {
    setRate(String(entry.rate));
    setDate(entry.date);
    setError("");
    setMode("edit");
  };

  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      await action();
      setMode("read");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const problem = validatePurchase({ rate, date });
    setError(problem);
    if (problem) return;
    run(() => onSave(entry.id, { rate: Number(rate), date }));
  };

  if (mode === "edit") {
    return (
      <li className="py-3">
        <PurchaseFields
          rate={rate}
          date={date}
          onRate={(v) => { setRate(v); if (error) setError(""); }}
          onDate={(v) => { setDate(v); if (error) setError(""); }}
          onSubmit={save}
          autoFocus
        />
        <ErrorLine>{error}</ErrorLine>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <button
            type="button"
            onClick={() => setMode("read")}
            className={`${CONTROL} rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className={`${CONTROL} rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-1.5 transition-colors`}
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
            Save
          </button>
        </div>
      </li>
    );
  }

  if (mode === "confirm") {
    return (
      <li className="py-3">
        <p className="text-sm font-semibold text-gray-700">
          Delete <span className="font-bold" dir="ltr">PKR {formatRate(entry.rate)}</span> from{" "}
          <span dir="ltr">{formatPurchaseDate(entry.date)}</span>?
        </p>
        <ErrorLine>{error}</ErrorLine>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <button
            type="button"
            onClick={() => setMode("read")}
            className={`${CONTROL} rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors`}
          >
            Keep
          </button>
          <button
            type="button"
            onClick={() => run(() => onRemove(entry.id))}
            disabled={busy}
            className={`${CONTROL} rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-1.5 transition-colors`}
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
            Delete
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="py-2.5">
      {/* Two lines rather than one: the rate, the date, who recorded it and two
          actions cannot share a single row on a 320px screen without either
          truncating or overflowing. */}
      <div className="flex items-center gap-2">
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isLatest ? "bg-emerald-500" : "bg-gray-200"}`} />
        <p
          className={`flex-1 min-w-0 text-sm tabular-nums truncate ${isLatest ? "font-bold text-gray-900" : "font-semibold text-gray-600"}`}
          dir="ltr"
        >
          PKR {formatRate(entry.rate)}
          {entry.unit && <span className="text-gray-400 font-medium"> / {entry.unit}</span>}
        </p>
        {isLatest && (
          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded flex-shrink-0">
            Latest
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 ps-3.5 mt-0.5">
        <p className="flex-1 min-w-0 text-xs text-gray-500 truncate" dir="ltr">
          {formatPurchaseDate(entry.date)}
          {entry.by && <span className="text-gray-400"> · {entry.by}</span>}
        </p>
        {editable && (
          <div className="flex items-center gap-0.5 flex-shrink-0">
            {onSave && (
              <button
                type="button"
                onClick={startEdit}
                aria-label={`Edit purchase of ${entry.rate} on ${entry.date}`}
                className={`${ICON_BUTTON} text-gray-400 hover:text-emerald-600 hover:bg-emerald-50`}
              >
                <Pencil size={15} />
              </button>
            )}
            {onRemove && (
              <button
                type="button"
                onClick={() => { setError(""); setMode("confirm"); }}
                aria-label={`Delete purchase of ${entry.rate} on ${entry.date}`}
                className={`${ICON_BUTTON} text-gray-400 hover:text-red-600 hover:bg-red-50`}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function HistoryList({ purchases, onSave, onRemove, emptyHint }) {
  const entries = normalizePurchases(purchases);
  if (entries.length === 0) {
    return <p className="text-xs text-gray-400 py-4 text-center">{emptyHint || "No purchase recorded yet."}</p>;
  }
  return (
    <ul className="divide-y divide-gray-100">
      {entries.map((entry, index) => (
        <PurchaseRow
          key={entry.id}
          entry={entry}
          isLatest={index === 0}
          onSave={onSave}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
}

/**
 * Cost sheet for one product, opened from the till.
 *
 * The counter is where a missing or wrong cost is actually noticed, so adding,
 * correcting and deleting all happen here rather than sending the shopkeeper to
 * the admin screen mid-sale.
 */
function PurchaseCostSheet({ product, onClose, onAdd, onEdit, onRemove }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!product) return null;

  const add = async (entry) => {
    setError("");
    setBusy(true);
    try {
      await onAdd(entry);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the purchase rate.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[88dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-gray-100 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 flex items-center gap-2">
              <Wallet size={16} className="text-gray-400 flex-shrink-0" />
              Purchase cost
            </h3>
            <p className="text-xs text-gray-500 truncate mt-0.5">{product.name}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className={`${ICON_BUTTON} -me-2 text-gray-500 hover:bg-gray-100`}
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <PurchaseEntryForm unit={product.unit} onAdd={add} busy={busy} />
          <ErrorLine>{error}</ErrorLine>
        </div>

        <div className="px-4 sm:px-5 py-2 overflow-y-auto flex-1">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider pt-1">History</p>
          <HistoryList
            purchases={product.purchases}
            onSave={onEdit}
            onRemove={onRemove}
            emptyHint="No purchase recorded yet — add the rate and the date you bought it."
          />
        </div>
      </div>
    </div>
  );
}

export { PurchaseSummary, HistoryList, PurchaseEntryForm, PurchaseCostSheet };
