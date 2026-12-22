export const MAX_EXPENSE_ENTRIES = 100;

// Add whole paisa so the displayed total matches the amounts saved per row.
export function storeExpenseTotal(entries) {
  return entries.reduce((total, entry) => {
    const amount = Number(entry.amount);
    return total + (Number.isFinite(amount) ? Math.round((amount + Number.EPSILON) * 100) : 0);
  }, 0) / 100;
}

export function normalizeStoreExpenses(inputs, defaultDate) {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error("Add at least one expense entry.");
  }
  if (inputs.length > MAX_EXPENSE_ENTRIES) {
    throw new Error(`You can save up to ${MAX_EXPENSE_ENTRIES} entries at a time.`);
  }
  return inputs.map((input, index) => {
    const label = String(input.label ?? "").trim();
    if (!label) throw new Error(`Entry ${index + 1}: a description is required.`);
    const value = Number(input.amount);
    const paisa = Math.round((value + Number.EPSILON) * 100);
    if (!Number.isFinite(value) || !Number.isSafeInteger(paisa) || paisa <= 0) {
      throw new Error(`Entry ${index + 1}: amount must be at least PKR 0.01.`);
    }
    const type = input.type === "capital" ? "capital" : "expense";
    return {
      type,
      label,
      amount: paisa / 100,
      category: String(input.category ?? "").trim() || (type === "capital" ? "Capital" : "Other"),
      account: input.account === "online" ? "online" : "cash",
      date: String(input.date ?? "").trim() || defaultDate,
      notes: String(input.notes ?? "").trim()
    };
  });
}
