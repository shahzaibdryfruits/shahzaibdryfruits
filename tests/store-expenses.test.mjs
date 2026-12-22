import test from "node:test";
import assert from "node:assert/strict";
import { MAX_EXPENSE_ENTRIES, normalizeStoreExpenses, storeExpenseTotal } from "../src/app/utils/storeExpenses.js";

const date = "2026-11-14";

test("multiple expenses keep their own descriptions, categories and prices", () => {
  const entries = normalizeStoreExpenses([
    { label: " Rent ", amount: "12500.50", category: "Rent", date, account: "cash", notes: " November " },
    { label: "Tea", amount: "150.25", category: "Tea / Food", date, account: "cash" }
  ], date);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], { type: "expense", label: "Rent", amount: 12500.5, category: "Rent", account: "cash", date, notes: "November" });
  assert.equal(entries[1].category, "Tea / Food");
  assert.equal(storeExpenseTotal(entries), 12650.75);
});

test("totals use paisa and match the amounts saved for every line", () => {
  const inputs = [{ label: "A", amount: "0.10" }, { label: "B", amount: "0.20" }, { label: "C", amount: "1.005" }];
  const entries = normalizeStoreExpenses(inputs, date);
  assert.equal(storeExpenseTotal(inputs), 1.31);
  assert.equal(storeExpenseTotal(entries), 1.31);
  assert.equal(entries[2].amount, 1.01);
  assert.equal(storeExpenseTotal([{ amount: "" }, { amount: "bad" }, { amount: Infinity }]), 0);
  assert.equal(storeExpenseTotal(entries.map((entry) => ({ amount: -entry.amount }))), -1.31);
});

test("a bad later row rejects the whole form before it can be saved", () => {
  const good = { label: "Rent", amount: "100" };
  for (const amount of ["", " ", null, undefined, "bad", Infinity, NaN, -1, 0, "0.001", Number.MAX_VALUE]) {
    assert.throws(() => normalizeStoreExpenses([good, { label: "Tea", amount }], date), /Entry 2: amount/);
  }
  assert.throws(() => normalizeStoreExpenses([good, { label: " ", amount: 20 }], date), /Entry 2: a description/);
});

test("single expenses and capital retain their existing account and date behavior", () => {
  const [expense] = normalizeStoreExpenses([{ label: "Fuel", amount: 100 }], date);
  assert.deepEqual(expense, { type: "expense", label: "Fuel", amount: 100, category: "Other", account: "cash", date, notes: "" });
  const [capital] = normalizeStoreExpenses([{ type: "capital", label: "Owner", amount: 500, account: "online", date: "2026-11-13" }], date);
  assert.equal(capital.type, "capital");
  assert.equal(capital.category, "Capital");
  assert.equal(capital.account, "online");
  assert.equal(capital.date, "2026-11-13");
});

test("empty and oversized batches are rejected to stay within one atomic write", () => {
  assert.throws(() => normalizeStoreExpenses([], date), /at least one/);
  assert.throws(() => normalizeStoreExpenses(null, date), /at least one/);
  const entries = Array.from({ length: MAX_EXPENSE_ENTRIES }, (_, index) => ({ label: `Expense ${index + 1}`, amount: 1 }));
  assert.equal(normalizeStoreExpenses(entries, date).length, MAX_EXPENSE_ENTRIES);
  assert.throws(() => normalizeStoreExpenses([...entries, entries[0]], date), /up to 100 entries/);
});
