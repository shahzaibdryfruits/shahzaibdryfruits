import { useApp } from "../../context/AppContext.jsx";
import { Plus, X } from "lucide-react";

// A bill can carry several extra charges (e.g. "Fuel 200", "Loading 150").
// Up to 20 rows are allowed; blank/zero rows are ignored when the bill is saved.
const MAX_EXPENSES = 20;
const emptyExpense = () => ({ label: "", amount: "" });

// Turn a saved bill's expense rows back into editable form state. Bills written
// before itemized expenses existed carry only a single `expense`/`expenseLabel`
// pair, which receiptFromDoc already folds into a one-row array.
function expensesFromReceipt(receipt) {
  const rows = Array.isArray(receipt?.expenses) ? receipt.expenses : [];
  if (!rows.length) return [emptyExpense()];
  return rows.map((row) => ({
    label: row?.label || "",
    amount: row?.amount != null ? String(row.amount) : ""
  }));
}

// Drop blank/zero rows and coerce to numbers — the shape processSale and
// editReceipt both expect.
function normalizeExpenses(expenses) {
  return expenses
    .map((row) => ({ label: (row.label || "").trim(), amount: Math.max(0, Number(row.amount) || 0) }))
    .filter((row) => row.amount > 0);
}

/* ── Expenses Editor (shared: POS checkout + bill editor) ─────────── */
// Renders the list of extra-charge rows with add/remove controls. Always keeps
// at least one row so the user can start typing without first pressing "Add".
function ExpensesEditor({ expenses, setExpenses }) {
  const { t } = useApp();
  const atMax = expenses.length >= MAX_EXPENSES;

  const updateRow = (idx, field, value) =>
    setExpenses((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  const addRow = () =>
    setExpenses((prev) => (prev.length >= MAX_EXPENSES ? prev : [...prev, emptyExpense()]));
  const removeRow = (idx) =>
    setExpenses((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length ? next : [emptyExpense()];
    });

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide">{t("expenses") || "Expenses"}</label>
        {expenses.length > 1 && (
          <span className="text-[10px] font-bold text-gray-400">{expenses.length}/{MAX_EXPENSES}</span>
        )}
      </div>
      <div className="space-y-2">
        {expenses.map((row, idx) => {
          const canRemove = expenses.length > 1 || row.label !== "" || row.amount !== "";
          return (
            <div key={idx} className="flex gap-2 items-center">
              <input
                type="text"
                value={row.label}
                onChange={(e) => updateRow(idx, "label", e.target.value)}
                placeholder={t("expensePlaceholder") || "e.g. Fuel charges"}
                className="flex-1 min-w-0 px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all"
              />
              <input
                type="number"
                value={row.amount}
                onChange={(e) => updateRow(idx, "amount", e.target.value)}
                placeholder="0"
                min="0"
                className="w-20 sm:w-24 flex-shrink-0 px-3 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all"
                dir="ltr"
              />
              <button
                type="button"
                onClick={() => removeRow(idx)}
                disabled={!canRemove}
                aria-label={t("remove") || "Remove expense"}
                className="w-8 h-8 flex-shrink-0 rounded-lg hover:bg-red-50 flex items-center justify-center text-red-400 disabled:text-gray-200 disabled:hover:bg-transparent transition-colors"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={addRow}
        disabled={atMax}
        className="mt-2 flex items-center gap-1.5 text-xs font-bold text-emerald-600 hover:text-emerald-700 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
      >
        <Plus size={13} /> {atMax ? (t("maxExpensesReached") || "Up to 20 expenses") : (t("addExpense") || "Add expense")}
      </button>
    </div>
  );
}

export { ExpensesEditor, MAX_EXPENSES, emptyExpense, expensesFromReceipt, normalizeExpenses };
