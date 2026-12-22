import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./StoreExpenses.css";
import { useApp, useLiveCollection } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { MAX_EXPENSE_ENTRIES, storeExpenseTotal } from "../../utils/storeExpenses.js";
import {
  Plus, Wallet, Banknote, Smartphone, Trash2, X, Loader2,
  ArrowDownLeft, ArrowUpRight, Search, TrendingDown, AlertTriangle, Check, ReceiptText
} from "lucide-react";

const money = (v) => (Number(v) || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 });
const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// Keep category choices consistent across every expense row.
const CATEGORIES = ["Rent", "Salaries", "Electricity", "Fuel", "Transport", "Supplies", "Repairs", "Tea / Food", "Other"];

const emptyEntry = () => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  label: "",
  category: "Other",
  amount: ""
});

const emptyForm = () => ({
  type: "expense",
  label: "",
  category: "Other",
  amount: "",
  entries: [emptyEntry()],
  account: "cash",
  date: todayKey(),
  notes: ""
});

const inputClass = "w-full min-w-0 min-h-11 rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-base text-gray-900 shadow-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-gray-50 sm:text-sm";
const labelClass = "mb-1.5 block text-sm font-semibold text-gray-700";
const secondaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50";

function ExpenseDialog({ children, titleId, descriptionId, onClose, busy, compact = false }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    const viewport = window.visualViewport;
    const resize = () => {
      dialog.style.setProperty("--expense-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      dialog.style.setProperty("--expense-viewport-top", `${viewport?.offsetTop ?? 0}px`);
    };
    resize();
    dialog.showModal();
    dialog.querySelector("[data-dialog-heading]")?.focus({ preventScroll: true });
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
      dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // A native modal keeps keyboard focus inside and makes the page behind it inert.
  return createPortal(
    <dialog
      ref={dialogRef}
      className={`expense-dialog${compact ? " expense-dialog--compact" : ""}`}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    >
      {children}
    </dialog>,
    document.body
  );
}

function StoreExpenses() {
  const { ledger, addStoreExpense, addStoreExpenses, deleteStoreExpense, showSuccess, showError } = useApp();
  const storeExpenses = useLiveCollection("storeExpenses");

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [query, setQuery] = useState("");
  const [monthFilter, setMonthFilter] = useState(todayKey().slice(0, 7));

  const pendingFocus = useRef(null);
  useEffect(() => {
    if (!pendingFocus.current) return;
    document.getElementById(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [form.entries]);

  const addEntry = () => {
    if (form.entries.length >= MAX_EXPENSE_ENTRIES) return;
    const entry = emptyEntry();
    pendingFocus.current = `expense-label-${entry.id}`;
    setForm((f) => ({ ...f, entries: [...f.entries, entry] }));
  };
  const removeEntry = (id) => {
    if (form.entries.length === 1) return;
    const index = form.entries.findIndex((entry) => entry.id === id);
    const next = form.entries[index + 1] || form.entries[index - 1];
    pendingFocus.current = `expense-label-${next.id}`;
    setForm((f) => ({ ...f, entries: f.entries.filter((entry) => entry.id !== id) }));
  };

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setEntry = (id, key, value) => setForm((f) => ({
    ...f,
    entries: f.entries.map((entry) => entry.id === id ? { ...entry, [key]: value } : entry)
  }));

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return storeExpenses
      .filter((r) => (monthFilter === "all" ? true : r.date.startsWith(monthFilter)))
      .filter((r) => !q || r.label.toLowerCase().includes(q) || r.category.toLowerCase().includes(q));
  }, [storeExpenses, query, monthFilter]);

  const pager = usePagination(rows, 15);

  // Months that actually have entries, so the filter can't offer empty periods.
  const months = useMemo(() => {
    const set = new Set(storeExpenses.map((r) => r.date.slice(0, 7)));
    set.add(todayKey().slice(0, 7));
    return Array.from(set).sort().reverse();
  }, [storeExpenses]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => {
          if (r.type === "capital") acc.capital += r.amount;
          else {
            acc.spent += r.amount;
            if (r.account === "cash") acc.spentCash += r.amount;
            else acc.spentOnline += r.amount;
          }
          return acc;
        },
        { spent: 0, spentCash: 0, spentOnline: 0, capital: 0 }
      ),
    [rows]
  );

  const amount = storeExpenseTotal(form.type === "capital" ? [form] : form.entries);
  const validAmount = (value) => {
    const paisa = Math.round((Number(value) + Number.EPSILON) * 100);
    return Number.isSafeInteger(paisa) && paisa > 0;
  };
  const canSave = form.date && (form.type === "capital"
    ? form.label.trim() && validAmount(form.amount)
    : form.entries.length > 0 && form.entries.every((entry) => entry.label.trim() && validAmount(entry.amount)));
  // Spending more than the till holds is allowed but must be deliberate — this
  // is the moment to suggest recording where the money actually came from.
  const overdrawn =
    form.type === "expense" &&
    amount > 0 &&
    amount > (form.account === "cash" ? ledger.cashBalance : ledger.bankBalance);

  const openForm = (type) => {
    setForm({ ...emptyForm(), type });
    setError(null);
    setShowForm(true);
  };

  const handleSave = async () => {
    if (saving) return;
    if (!canSave) {
      setError("Add a description, a valid date, and an amount of at least PKR 0.01 for every entry.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (form.type === "capital") {
        await addStoreExpense({ ...form, amount });
      } else {
        await addStoreExpenses(form.entries.map((entry) => ({
          type: "expense",
          label: entry.label,
          category: entry.category,
          amount: entry.amount,
          account: form.account,
          date: form.date,
          notes: form.notes
        })));
      }
      showSuccess?.(form.type === "capital" ? "Capital added" : `${form.entries.length} expense${form.entries.length === 1 ? "" : "s"} recorded`);
      setShowForm(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save.";
      setError(msg);
      showError?.(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || saving) return;
    setSaving(true);
    setError(null);
    try {
      await deleteStoreExpense(deleteTarget.id);
      showSuccess?.("Entry removed — balance restored");
      setDeleteTarget(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not delete.";
      setError(message);
      showError?.(message);
    } finally {
      setSaving(false);
    }
  };

  const isCapital = form.type === "capital";
  const accountBalance = form.account === "cash" ? ledger.cashBalance : ledger.bankBalance;
  const balanceAfter = accountBalance + (isCapital ? amount : -amount);
  const periodLabel = monthFilter === "all" ? "All time" : new Date(`${monthFilter}-01T12:00:00`).toLocaleDateString("en-PK", { month: "long", year: "numeric" });

  return (
    <div className="expense-page mx-auto w-full min-w-0 max-w-7xl space-y-5 sm:space-y-6">
      <header className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700"><Wallet size={22} /></span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">Expenses &amp; Cash</h1>
            <p className="mt-1 text-sm leading-relaxed text-gray-600">Track shop expenses, money added, and available balances.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:self-start xl:shrink-0">
          <button type="button" onClick={() => openForm("capital")} className={secondaryButton}><ArrowDownLeft size={17} className="shrink-0" />Add Capital</button>
          <button type="button" onClick={() => openForm("expense")} className={primaryButton}><Plus size={17} className="shrink-0" />Add Expense</button>
        </div>
      </header>

      <section aria-label="Cash and expense overview" className="grid min-w-0 grid-cols-1 gap-3 min-[440px]:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Cash in hand", value: ledger.cashBalance, icon: Banknote, detail: ledger.cashBalance < 0 ? "Cash balance is below zero" : "Available in the till", tone: ledger.cashBalance < 0 ? "text-red-700" : "text-gray-900", warning: ledger.cashBalance < 0 },
          { label: "Online / bank", value: ledger.bankBalance, icon: Smartphone, detail: "Available in your bank account", tone: ledger.bankBalance < 0 ? "text-red-700" : "text-gray-900", warning: ledger.bankBalance < 0 },
          { label: "Expenses", value: totals.spent, icon: TrendingDown, detail: `${money(totals.spentCash)} cash · ${money(totals.spentOnline)} online`, tone: "text-red-700", period: true },
          { label: "Capital added", value: totals.capital, icon: ArrowDownLeft, detail: "Money added to the shop", tone: "text-emerald-700", period: true }
        ].map(({ label, value, icon: Icon, detail, tone, warning, period }) => (
          <div key={label} className={`min-w-0 rounded-2xl border p-4 sm:p-5 ${warning ? "border-red-200 bg-red-50" : "border-gray-200 bg-white"}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-gray-600">{label}</p>
              <Icon size={18} className="shrink-0 text-gray-500" />
            </div>
            <p className={`mt-3 flex min-w-0 flex-wrap items-baseline gap-x-1.5 tabular-nums ${tone}`} dir="ltr">
              <span className="text-xs font-semibold">PKR</span>
              <span className="min-w-0 text-2xl font-bold tracking-tight [overflow-wrap:anywhere]">{money(value)}</span>
            </p>
            <p className="mt-2 text-xs leading-relaxed text-gray-600 [overflow-wrap:anywhere]">{detail}</p>
            {period && <p className="mt-1 text-xs text-gray-500">{periodLabel}{query.trim() ? " · Matching entries" : ""}</p>}
          </div>
        ))}
      </section>

      <section aria-labelledby="expense-history-title" className="min-w-0 overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="space-y-4 border-b border-gray-200 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="expense-history-title" className="text-base font-bold text-gray-900">Transaction history</h2>
              <p className="mt-0.5 text-sm text-gray-600">{periodLabel} · {rows.length} {rows.length === 1 ? "entry" : "entries"}</p>
            </div>
            {query.trim() && <button type="button" onClick={() => setQuery("")} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-emerald-700 hover:bg-emerald-50">Clear search</button>}
          </div>
          <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,220px)]">
            <div className="relative min-w-0">
              <label htmlFor="expense-search" className="sr-only">Search descriptions or categories</label>
              <Search size={18} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input id="expense-search" type="search" value={query} onChange={(e) => { setQuery(e.target.value); pager.setPage(1); }} placeholder="Search descriptions or categories" className={`${inputClass} ps-10`} />
            </div>
            <div className="min-w-0">
              <label htmlFor="expense-period" className="sr-only">Filter transactions by month</label>
              <select id="expense-period" value={monthFilter} onChange={(e) => { setMonthFilter(e.target.value); pager.setPage(1); }} className={inputClass}>
                {months.map((month) => <option key={month} value={month}>{new Date(`${month}-01T12:00:00`).toLocaleDateString("en-PK", { month: "long", year: "numeric" })}</option>)}
                <option value="all">All time</option>
              </select>
            </div>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-12 text-center sm:py-16">
            <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100 text-gray-500"><ReceiptText size={26} /></span>
            <h3 className="text-base font-bold text-gray-800">{query.trim() ? "No matching transactions" : "No transactions for this period"}</h3>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-gray-600">{query.trim() ? "Try another description or category, or clear your search." : "Record an expense or add capital to keep your shop balances up to date."}</p>
            <button type="button" onClick={() => query.trim() ? setQuery("") : openForm("expense")} className={`${secondaryButton} mt-5`}>{query.trim() ? "Clear search" : "Add your first expense"}</button>
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {pager.pageItems.map((row) => {
              const capital = row.type === "capital";
              return (
                <li key={row.id} className="expense-transaction p-4 sm:px-5 sm:py-4">
                  <span className={`expense-transaction-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${capital ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"}`}>
                    {capital ? <ArrowDownLeft size={19} /> : <ArrowUpRight size={19} />}
                  </span>
                  <div className="expense-transaction-description min-w-0">
                    <p className="text-sm font-semibold leading-relaxed text-gray-900 [overflow-wrap:anywhere]">{row.label}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-600">
                      <span className="rounded-md bg-gray-100 px-2 py-1 font-medium [overflow-wrap:anywhere]">{row.category}</span>
                      <span className="inline-flex items-center gap-1">{row.account === "cash" ? <Banknote size={13} /> : <Smartphone size={13} />}{row.account === "cash" ? "Cash" : "Online"}</span>
                      <time dateTime={row.date}>{row.date}</time>
                    </div>
                    {row.notes && <p className="mt-2 text-xs leading-relaxed text-gray-600 [overflow-wrap:anywhere]">{row.notes}</p>}
                  </div>
                  <p className={`expense-transaction-amount min-w-0 text-sm font-bold tabular-nums [overflow-wrap:anywhere] ${capital ? "text-emerald-700" : "text-red-700"}`} dir="ltr">
                    <span className="sr-only">{capital ? "Capital added: " : "Expense: "}</span>{capital ? "+" : "−"} PKR {money(row.amount)}
                  </p>
                  <button type="button" onClick={() => { setError(null); setDeleteTarget(row); }} aria-label={`Remove ${row.label}`} className="expense-transaction-remove flex h-11 w-11 items-center justify-center rounded-xl text-gray-500 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600"><Trash2 size={17} /></button>
                </li>
              );
            })}
          </ul>
        )}
        <Pagination page={pager.page} totalPages={pager.totalPages} from={pager.from} to={pager.to} total={pager.total} onChange={pager.setPage} className="border-t border-gray-200 [&_button]:h-11 [&_button]:w-11" />
      </section>

      {showForm && (
        <ExpenseDialog titleId="expense-form-title" descriptionId="expense-form-description" busy={saving} onClose={() => setShowForm(false)}>
          <form onSubmit={(event) => { event.preventDefault(); handleSave(); }} className="expense-dialog-layout" aria-busy={saving}>
            <header className="flex shrink-0 items-start gap-3 border-b border-gray-200 px-4 py-4 sm:px-6 sm:py-5">
              <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 sm:flex">{isCapital ? <ArrowDownLeft size={22} /> : <ReceiptText size={22} />}</span>
              <div className="min-w-0 flex-1">
                <h2 id="expense-form-title" data-dialog-heading tabIndex={-1} className="text-lg font-bold text-gray-900 outline-none sm:text-xl">{isCapital ? "Add Capital" : "Add Expense"}</h2>
                <p id="expense-form-description" className="mt-1 text-sm leading-relaxed text-gray-600">{isCapital ? "Record money added to your shop." : "Add your expenses and review the total before saving."}</p>
              </div>
              <button type="button" onClick={() => setShowForm(false)} disabled={saving} aria-label="Close form" className="-me-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"><X size={21} /></button>
            </header>

            <div className="expense-dialog-scroll">
              <fieldset disabled={saving} className="min-w-0 space-y-6 disabled:opacity-60">
                <legend className="sr-only">{isCapital ? "Capital details" : "Expense details"}</legend>
                <section aria-labelledby="expense-payment-title" className="space-y-4">
                  <h3 id="expense-payment-title" className="text-sm font-bold text-gray-900">Payment details</h3>
                  <div className="grid min-w-0 gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
                    <div className="min-w-0">
                      <label htmlFor="expense-date" className={labelClass}>Date <span className="text-red-600" aria-hidden="true">*</span></label>
                      <input id="expense-date" type="date" required value={form.date} onChange={(e) => set("date", e.target.value)} className={inputClass} />
                    </div>
                    <fieldset className="min-w-0">
                      <legend className={labelClass}>{isCapital ? "Paid into" : "Paid from"}</legend>
                      <div className="grid min-w-0 grid-cols-2 gap-2">
                        {[{ key: "cash", label: "Cash / till", icon: Banknote }, { key: "online", label: "Online / bank", icon: Smartphone }].map(({ key, label, icon: Icon }) => (
                          <label key={key} className={`relative flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 py-2.5 text-sm font-semibold transition has-focus-visible:ring-2 has-focus-visible:ring-emerald-500 ${form.account === key ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}>
                            <input type="radio" name="expense-account" value={key} checked={form.account === key} onChange={() => set("account", key)} className="sr-only" />
                            <Icon size={17} className="shrink-0" />{label}{form.account === key && <Check size={15} className="hidden shrink-0 sm:block" />}
                          </label>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-gray-600">Available: <bdi className="font-semibold tabular-nums">PKR {money(accountBalance)}</bdi></p>
                    </fieldset>
                  </div>
                </section>

                {isCapital ? (
                  <section aria-label="Capital entry" className="grid min-w-0 gap-4 border-t border-gray-200 pt-5 sm:grid-cols-[minmax(0,1fr)_200px]">
                    <div className="min-w-0">
                      <label htmlFor="capital-description" className={labelClass}>Description <span className="text-red-600" aria-hidden="true">*</span></label>
                      <input id="capital-description" type="text" required pattern=".*\S.*" value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="e.g. Owner cash injection" className={inputClass} />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="capital-amount" className={labelClass}>Amount (PKR) <span className="text-red-600" aria-hidden="true">*</span></label>
                      <input id="capital-amount" type="number" required min="0.01" step="0.01" dir="ltr" inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="0.00" className={`${inputClass} tabular-nums`} />
                    </div>
                  </section>
                ) : (
                  <section aria-labelledby="expense-entries-title" className="space-y-3 border-t border-gray-200 pt-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 id="expense-entries-title" className="text-sm font-bold text-gray-900">Expense entries <span className="ms-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{form.entries.length}</span></h3>
                      <p className="text-xs text-gray-600">All entries share the payment details above.</p>
                    </div>
                    <div className="expense-entry-head" aria-hidden="true"><span>#</span><span>Description *</span><span>Category</span><span>Amount (PKR) *</span><span /></div>
                    <div className="space-y-3">
                      {form.entries.map((entry, index) => (
                        <div key={entry.id} className="expense-entry">
                          <span className="expense-entry-number text-xs font-bold text-gray-600"><span className="md:sr-only">Expense </span>{index + 1}</span>
                          <div className="expense-entry-label min-w-0">
                            <label htmlFor={`expense-label-${entry.id}`} className={`${labelClass} md:sr-only`}>Description <span className="text-red-600" aria-hidden="true">*</span><span className="sr-only"> for expense {index + 1}</span></label>
                            <input id={`expense-label-${entry.id}`} type="text" required pattern=".*\S.*" value={entry.label} onChange={(e) => setEntry(entry.id, "label", e.target.value)} placeholder="e.g. Transport or shop rent" className={inputClass} />
                          </div>
                          <div className="expense-entry-category min-w-0">
                            <label htmlFor={`expense-category-${entry.id}`} className={`${labelClass} md:sr-only`}>Category<span className="sr-only"> for expense {index + 1}</span></label>
                            <select id={`expense-category-${entry.id}`} value={entry.category} onChange={(e) => setEntry(entry.id, "category", e.target.value)} className={inputClass}>{CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}</select>
                          </div>
                          <div className="expense-entry-amount min-w-0">
                            <label htmlFor={`expense-amount-${entry.id}`} className={`${labelClass} md:sr-only`}>Amount (PKR) <span className="text-red-600" aria-hidden="true">*</span><span className="sr-only"> for expense {index + 1}</span></label>
                            <input id={`expense-amount-${entry.id}`} type="number" required min="0.01" step="0.01" dir="ltr" inputMode="decimal" value={entry.amount} onChange={(e) => setEntry(entry.id, "amount", e.target.value)} placeholder="0.00" className={`${inputClass} font-semibold tabular-nums`} />
                          </div>
                          <button type="button" aria-label={`Remove expense ${index + 1}`} disabled={form.entries.length === 1} onClick={() => removeEntry(entry.id)} className="expense-entry-remove flex h-11 w-11 items-center justify-center rounded-xl text-gray-500 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-30"><Trash2 size={17} /></button>
                        </div>
                      ))}
                    </div>
                    <button type="button" onClick={addEntry} disabled={form.entries.length >= MAX_EXPENSE_ENTRIES} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-400 bg-emerald-50/40 px-3 py-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={18} />Add another expense</button>
                    <p className="text-xs leading-relaxed text-gray-600">{form.entries.length >= MAX_EXPENSE_ENTRIES ? `You can save up to ${MAX_EXPENSE_ENTRIES} entries at a time.` : "Description and amount are required for each entry."}</p>
                  </section>
                )}

                <div>
                  <label htmlFor="expense-notes" className={labelClass}>Notes <span className="font-normal text-gray-500">(optional)</span></label>
                  <textarea id="expense-notes" rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder={isCapital ? "Any extra details about this deposit" : "Any extra details for these expenses"} className={`${inputClass} resize-y`} />
                </div>
                {overdrawn && <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status"><AlertTriangle size={18} className="mt-0.5 shrink-0" /><p className="min-w-0 leading-relaxed">These expenses exceed your {form.account === "cash" ? "cash" : "bank"} balance by <bdi className="font-bold">PKR {money(amount - accountBalance)}</bdi>. You can still save, or add capital to cover the difference.</p></div>}
              </fieldset>
            </div>

            <footer className="expense-dialog-footer shrink-0 space-y-3 border-t border-gray-200 bg-white">
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-1" aria-live="polite" aria-atomic="true">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gray-900">{isCapital ? "Capital to add" : "Total expenses"}</p>
                  <p className="mt-0.5 text-xs text-gray-600">{isCapital ? "1 deposit" : `${form.entries.length} ${form.entries.length === 1 ? "entry" : "entries"}`}</p>
                </div>
                <p className="min-w-0 text-xl font-bold text-emerald-800 tabular-nums [overflow-wrap:anywhere] sm:text-2xl" dir="ltr"><span className="text-sm font-semibold">PKR</span> {money(amount)}</p>
              </div>
              <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className={`min-w-0 text-xs leading-relaxed ${balanceAfter < 0 ? "text-amber-800" : "text-gray-600"}`}>{form.account === "cash" ? "Cash" : "Bank"} balance after {isCapital ? "deposit" : "payment"}: <bdi className="font-semibold tabular-nums">PKR {money(balanceAfter)}</bdi></p>
                <div className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] gap-2 sm:flex">
                  <button type="button" onClick={() => setShowForm(false)} disabled={saving} className={secondaryButton}>Cancel</button>
                  <button type="submit" disabled={saving} className={`${primaryButton} sm:min-w-40`}>{saving ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />}{saving ? "Saving…" : isCapital ? "Add Capital" : "Save expenses"}</button>
                </div>
              </div>
            </footer>
          </form>
        </ExpenseDialog>
      )}

      {deleteTarget && (
        <ExpenseDialog compact titleId="expense-delete-title" descriptionId="expense-delete-description" busy={saving} onClose={() => setDeleteTarget(null)}>
          <div className="expense-dialog-layout">
            <div className="expense-dialog-scroll space-y-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-700"><Trash2 size={23} /></span>
              <h2 id="expense-delete-title" data-dialog-heading tabIndex={-1} className="text-xl font-bold text-gray-900 outline-none">Remove this entry?</h2>
              <p id="expense-delete-description" className="text-sm leading-relaxed text-gray-600 [overflow-wrap:anywhere]"><strong className="text-gray-900">{deleteTarget.label}</strong> — <bdi className="font-semibold">PKR {money(deleteTarget.amount)}</bdi>. This will {deleteTarget.type === "capital" ? "deduct the deposit from" : "return the amount to"} your {deleteTarget.account === "cash" ? "cash" : "bank"} balance.</p>
            </div>
            <div className="expense-dialog-footer grid grid-cols-2 gap-2 border-t border-gray-200">
              {error && <p role="alert" className="col-span-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
              <button type="button" onClick={() => setDeleteTarget(null)} disabled={saving} className={secondaryButton}>Cancel</button>
              <button type="button" onClick={handleDelete} disabled={saving} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-50">{saving && <Loader2 size={17} className="animate-spin" />}{saving ? "Removing…" : "Remove entry"}</button>
            </div>
          </div>
        </ExpenseDialog>
      )}
    </div>
  );
}

export { StoreExpenses };
