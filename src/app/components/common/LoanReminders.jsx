import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router";
import { AlertTriangle, Bell, Check, ChevronRight, Phone, X } from "lucide-react";
import { useApp } from "../../context/AppContext.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { firebaseConfig } from "../../firebase.js";
import { useLoanReminders } from "../../hooks/useLoanReminders.js";
import { makeTr } from "../../utils/tr.js";
import { callLink } from "../../utils/contactLinks.js";
import { DAILY_LOAN_REMINDER_DAYS } from "../../utils/loanReminders.js";

const dailySeen = new Map();

function CustomerCall({ customer, t }) {
  const tr = makeTr(t);
  const href = callLink(customer.phone) || callLink(customer.phone2);
  const label = `${tr("callCustomer", "Call")}: ${customer.name}`;
  const classes = "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-bold text-emerald-800 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-600";
  return href ? <a href={href} aria-label={label} className={classes}><Phone size={16} />{tr("callCustomer", "Call")}</a>
    : <button type="button" disabled aria-label={label} className={`${classes} cursor-not-allowed opacity-50`} title={tr("noPhone", "No phone number")}><Phone size={16} />{tr("noPhone", "No phone number")}</button>;
}

function DailyLoanPopup({ reminders, day, storageKey, t, onView }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef(null);
  const tr = makeTr(t);
  const late = reminders.filter((status) => status.ageDays >= DAILY_LOAN_REMINDER_DAYS);
  const seenKey = `loan-reminders-daily:${storageKey}`;
  useEffect(() => {
    if (!late.length) { setOpen(false); return; }
    const show = () => {
      if (document.visibilityState === "hidden") return;
      let seen = dailySeen.get(seenKey);
      try { seen = localStorage.getItem(seenKey) || seen; } catch { /* Fall back to this app session. */ }
      if (seen === day) return;
      dailySeen.set(seenKey, day);
      try { localStorage.setItem(seenKey, day); } catch { /* Storage can be disabled. */ }
      setOpen(true);
    };
    show();
    document.addEventListener("visibilitychange", show);
    window.addEventListener("focus", show);
    return () => {
      document.removeEventListener("visibilitychange", show);
      window.removeEventListener("focus", show);
    };
  }, [day, seenKey, late.length]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key !== "Tab") return;
      const focusable = [...(dialogRef.current?.querySelectorAll('button:not(:disabled), a[href], [tabindex="0"]') || [])];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) {
        event.preventDefault(); first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);
  if (!open || !late.length) return null;
  return createPortal(<div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-5 print:hidden" onClick={() => setOpen(false)}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="daily-loan-title" aria-describedby="daily-loan-description" tabIndex={-1} dir={document.documentElement.dir || "ltr"} onClick={(event) => event.stopPropagation()} className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl outline-none sm:max-w-xl sm:rounded-3xl">
      <header className="shrink-0 border-b border-gray-100 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-800"><Bell size={22} /></span>
          <div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-wide text-amber-800">{tr("dailyLoanReview", "Daily loan review")}</p><h2 id="daily-loan-title" className="mt-1 text-xl font-extrabold text-gray-900">{tr("dailyLoanTitle", "Customers to follow up")}</h2></div>
          <button type="button" onClick={() => setOpen(false)} aria-label={tr("close", "Close")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100"><X size={20} /></button>
        </div>
        <p id="daily-loan-description" className="mt-3 text-sm text-gray-600">{tr("dailyLoanDescription", "These customers have an unpaid balance and no repayment for 3 weeks or more.")}</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3"><span className="text-sm font-bold text-amber-900">{late.length} {tr("loanFollowUpAccounts", "customers to follow up")}</span><span className="font-extrabold text-gray-900" dir="ltr">PKR {late.reduce((sum, status) => sum + Number(status.customer.remainingLoan), 0).toLocaleString()}</span></div>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:px-6">
        {late.map((status) => <article key={status.customer.id} className="rounded-2xl border border-gray-200 p-4">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-bold text-gray-900">{status.customer.name}</h3>{status.customer.location && <p className="mt-0.5 break-words text-xs text-gray-500">{status.customer.location}</p>}</div><span className="shrink-0 text-sm font-extrabold text-gray-900" dir="ltr">PKR {Number(status.customer.remainingLoan).toLocaleString()}</span></div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><LoanAgeBadge status={status} t={t} /><CustomerCall customer={status.customer} t={t} /></div>
          <button type="button" onClick={() => { setOpen(false); onView(status.customer.id); }} className="mt-2 min-h-11 text-xs font-bold text-emerald-800 underline underline-offset-4">{tr("viewAccount", "View account")}</button>
        </article>)}
      </div>
      <footer className="shrink-0 border-t border-gray-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6"><button type="button" onClick={() => setOpen(false)} className="min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-bold text-white hover:bg-emerald-800">{tr("dailyLoanDone", "Done for today")}</button><p className="mt-2 text-center text-[11px] text-gray-500">{tr("dailyLoanReset", "Shown once a day on this device. Resets at 1 AM Pakistan time.")}</p></footer>
    </section>
  </div>, document.body);
}

export function loanReminderLabel(status, t) {
  const tr = makeTr(t);
  return `${Math.floor(status.ageDays / 7)} ${tr("loanWeeksLate", "week(s) late")} · ${status.ageDays} ${tr("loanDays", "days")}`;
}

export function LoanAgeBadge({ status, t }) {
  if (!status?.needsReminder) return null;
  return <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${status.overdue ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
    {status.overdue && <AlertTriangle size={12} />}{loanReminderLabel(status, t)}
    {status.estimated && <span title={makeTr(t)("loanAgeEstimated", "Age estimated from available account history")}>≈</span>}
  </span>;
}

export function LoanReminderSummary({ reminders, t, onSelect, totalAccounts, selected = "all" }) {
  const tr = makeTr(t);
  const buckets = [
    ["week1", tr("loanWeek1", "1 week")], ["week2", tr("loanWeek2", "2 weeks")],
    ["week3", tr("loanWeek3", "3 weeks")], ["week4", tr("loanWeek4", "4 weeks+")],
    ["overdue", tr("loanOverdue", "3 weeks+ · follow up")]
  ];
  const overdue = reminders.filter((r) => r.overdue);
  return <section className="rounded-2xl border border-amber-200 bg-white p-4 sm:p-5 space-y-3" aria-label={tr("loanReminders", "Loan reminders")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-bold text-gray-900"><Bell size={17} className="text-amber-700" />{tr("loanReminders", "Loan reminders")}</h2>
      <span className="text-xs font-semibold text-red-800">{overdue.length} {tr("loanFollowUpAccounts", "customers to follow up")} · PKR {overdue.reduce((sum, r) => sum + Number(r.customer.remainingLoan), 0).toLocaleString()}</span>
    </div>
    <p className="text-xs text-gray-500">{tr("loanReminderPolicy", "Counted from the loan date or latest repayment. Any repayment restarts the count. Reminders begin after 7 days; follow up after 21 days. Due dates do not affect reminders.")}</p>
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
      {[["all", tr("loanAllAccounts", "All accounts")], ...buckets].map(([key, label]) => {
        const count = key === "all" ? (totalAccounts ?? reminders.length) : reminders.filter((r) => key === "overdue" ? r.overdue : r.group === key).length;
        return <button key={key} type="button" onClick={() => onSelect(key)} aria-pressed={selected === key} className={`min-h-[56px] rounded-xl border px-3 py-2 text-start transition-colors ${selected === key ? "border-emerald-500 bg-emerald-50" : key === "overdue" && count ? "border-red-200 bg-red-50 hover:bg-red-100" : "border-gray-200 bg-gray-50 hover:bg-gray-100"}`}>
          <span className="block text-[11px] font-semibold text-gray-600">{label}</span>
          <span className={`text-lg font-extrabold tabular-nums ${key === "overdue" ? "text-red-800" : "text-gray-900"}`}>{count}</span>
        </button>;
      })}
    </div>
  </section>;
}

export function LoanRemindersBell() {
  const { customers, t } = useApp();
  const { profile } = useAuth();
  const { reminders, reminderDay } = useLoanReminders(customers);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const tr = makeTr(t);
  const [open, setOpen] = useState(false);
  const accountKey = `${firebaseConfig.projectId}:${profile?.id || profile?.email || "admin"}`;
  const storageKey = `loan-reminders-reviewed-v2:${accountKey}`;
  const [reviewed, setReviewed] = useState({});
  const hostRef = useRef(null);
  const buttonRef = useRef(null);
  useEffect(() => {
    const read = () => {
      try {
        const value = JSON.parse(localStorage.getItem(storageKey) || "{}");
        setReviewed(value && typeof value === "object" && !Array.isArray(value) ? value : {});
      } catch { setReviewed({}); }
    };
    read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [storageKey]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e) => { if (!hostRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const unread = reminders.filter((r) => !reviewed[r.key]).length;
  const markReviewed = () => {
    const next = Object.fromEntries(reminders.map((r) => [r.key, true]));
    setReviewed(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Reminders still work when storage is disabled. */ }
  };
  const goToLoans = (customerId) => {
    setOpen(false);
    navigate(pathname.startsWith("/admin") ? `/admin/loans${customerId ? `?customer=${encodeURIComponent(customerId)}` : "?reminder=all"}` : `/employee/customers${customerId ? `?customer=${encodeURIComponent(customerId)}` : ""}`);
  };
  return <div ref={hostRef} className="relative">
    <button ref={buttonRef} type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="loan-reminder-panel" aria-label={`${tr("loanReminders", "Loan reminders")}: ${unread}`} className="relative flex h-10 w-10 items-center justify-center rounded-xl text-gray-600 hover:bg-amber-50">
      <Bell size={20} />
      {unread > 0 && <span className="absolute -top-0.5 -end-0.5 min-w-5 rounded-full bg-red-700 px-1 text-[10px] leading-5 font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <div id="loan-reminder-panel" className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:top-12 sm:end-0 w-auto sm:w-96 rounded-2xl border border-gray-200 bg-white shadow-xl max-h-[75dvh] overflow-y-auto" aria-label={tr("loanReminders", "Loan reminders")}>
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 p-4">
        <h2 className="font-bold text-gray-900">{tr("loanReminders", "Loan reminders")}</h2>
        <button type="button" onClick={() => setOpen(false)} aria-label={tr("close", "Close")} className="rounded-lg p-2 hover:bg-gray-100"><X size={16} /></button>
      </div>
      {reminders.length === 0 ? <p className="p-5 text-sm text-gray-500">{tr("loanNoReminders", "No loan reminders due.")}</p> : <>
        <button type="button" onClick={markReviewed} className="m-3 flex items-center gap-1.5 text-xs font-bold text-emerald-800"><Check size={14} />{tr("loanMarkReviewed", "Mark all reviewed")}</button>
        <div className="divide-y divide-gray-100">
          {reminders.map((status) => <div key={status.key} className={`flex w-full items-center gap-2 p-3 ${!reviewed[status.key] ? "bg-amber-50/50" : ""}`}><button type="button" onClick={() => goToLoans(status.customer.id)} className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl p-1 text-start hover:bg-gray-50">
            <span className="min-w-0 space-y-1"><span className="block truncate text-sm font-bold text-gray-900">{status.customer.name}</span><LoanAgeBadge status={status} t={t} /><span className="block text-xs text-gray-600" dir="ltr">PKR {Number(status.customer.remainingLoan).toLocaleString()}</span></span>
            <ChevronRight size={16} className="shrink-0 text-gray-400" />
          </button><CustomerCall customer={status.customer} t={t} /></div>)}
        </div>
      </>}
      <button type="button" onClick={() => goToLoans()} className="w-full border-t border-gray-100 p-3 text-sm font-bold text-emerald-800 hover:bg-emerald-50">{tr("loanViewAccounts", "View loan accounts")}</button>
    </div>}
    <DailyLoanPopup reminders={reminders} day={reminderDay} storageKey={accountKey} t={t} onView={goToLoans} />
  </div>;
}
