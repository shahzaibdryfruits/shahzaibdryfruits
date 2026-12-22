import { useMemo } from "react";
import { useNavigate } from "react-router";
import { useApp } from "../../context/AppContext.jsx";
import {
  Banknote, Smartphone, Clock, Wallet, ChevronRight, TrendingUp, CalendarDays
} from "lucide-react";

const money = (v) => (Number(v) || 0).toLocaleString();
// Local day, not UTC — a receipt's `date` is written with
// toLocaleDateString("en-CA"), so in PKT (UTC+5) a toISOString() key pointed at
// yesterday until 5am and today's takings showed as zero.
const todayKey = () => new Date().toLocaleDateString("en-CA");

/**
 * Today's takings, split by where the money actually went, plus what's left in
 * the till and the bank.
 *
 * Reads from the `receipts` already loaded by the calling screen rather than
 * the pre-aggregated salesDaily document, for one reason: those aggregates only
 * started carrying cash/online/loan when the split was added, so bills written
 * before that would silently vanish from the breakdown. Summing receipts is a
 * few more rows but is correct for the whole history.
 */
function DailySalePanel({ receipts, basePath = "/admin" }) {
  const { ledger } = useApp();
  const navigate = useNavigate();
  const today = todayKey();
  const month = today.slice(0, 7);

  const stats = useMemo(() => {
    const blank = () => ({ cash: 0, online: 0, credit: 0, sold: 0, recovered: 0, bills: 0 });
    const day = blank();
    const mtd = blank();
    for (const r of receipts) {
      const inMonth = String(r.date || "").startsWith(month);
      for (const acc of [r.date === today ? day : null, inMonth ? mtd : null]) {
        if (!acc) continue;
        const cash = Number(r.cashPaid) || 0;
        const online = Number(r.onlinePaid) || 0;
        // The value of THIS bill. `total` would add the customer's carried-over
        // balance, so summing it would count the same old debt again on every
        // bill they take — inflating the day by money that was never sold.
        const sold = Number(r.netSubtotal) || 0;
        const settled = cash + online + (Number(r.borrowDeduction) || 0);
        acc.cash += cash;
        acc.online += online;
        acc.sold += sold;
        // Payment isn't earmarked, so anything beyond today's goods is the
        // customer clearing old dues — that's recovery, not a sale.
        acc.credit += Math.max(0, sold - settled);
        acc.recovered += Math.max(0, settled - sold);
        acc.bills += 1;
      }
    }
    return { day, mtd };
  }, [receipts, today, month]);

  const { day, mtd } = stats;
  // Proportioned against what was actually sold today.
  const barBase = Math.max(day.sold, 1);

  const openReceipts = (filter) => navigate(`${basePath}/receipts?date=${today}${filter ? `&tender=${filter}` : ""}`);

  const tiles = [
    { key: "cash", label: "Cash", value: day.cash, icon: Banknote, tone: "text-emerald-700", chip: "bg-emerald-50 border-emerald-200", bar: "bg-emerald-500" },
    { key: "online", label: "Online", value: day.online, icon: Smartphone, tone: "text-sky-700", chip: "bg-sky-50 border-sky-200", bar: "bg-sky-500" },
    { key: "loan", label: "On credit", value: day.credit, icon: Clock, tone: "text-red-600", chip: "bg-red-50 border-red-200", bar: "bg-red-500" }
  ];

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-bold text-gray-800 flex items-center gap-2">
            <TrendingUp size={16} className="text-emerald-600" />
            Today&apos;s Sale
          </h2>
          <p className="text-[11px] text-gray-400 mt-0.5">
            {day.bills} {day.bills === 1 ? "bill" : "bills"}
          </p>
        </div>
        <button
          onClick={() => openReceipts()}
          className="flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1.5 rounded-lg transition-colors flex-shrink-0"
        >
          All bills <ChevronRight size={13} />
        </button>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Collected vs credit */}
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">Sold today</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-gray-900 tabular-nums" dir="ltr">PKR {money(day.sold)}</p>
            <p className="text-[11px] text-gray-400 mt-0.5">Goods and charges billed today — old dues excluded</p>
          </div>
          {day.recovered > 0 && (
            <div className="text-end">
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">Old dues recovered</p>
              <p className="text-lg font-extrabold text-emerald-700 tabular-nums" dir="ltr">PKR {money(day.recovered)}</p>
            </div>
          )}
        </div>

        {/* Proportion bar */}
        <div className="flex h-2 rounded-full overflow-hidden bg-gray-100">
          {tiles.map((s) => s.value > 0 && (
            <div key={s.key} className={s.bar} style={{ width: `${(s.value / barBase) * 100}%` }} title={`${s.label}: ${money(s.value)}`} />
          ))}
        </div>

        {/* Each split is a way in — tapping opens exactly those bills */}
        <div className="grid grid-cols-3 gap-2">
          {tiles.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.key}
                onClick={() => openReceipts(s.key)}
                className={`text-left p-2.5 sm:p-3 rounded-xl border transition-all hover:shadow-sm active:scale-[0.98] ${s.chip}`}
              >
                <span className={`flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide ${s.tone}`}>
                  <Icon size={11} /> {s.label}
                </span>
                <span className={`block text-sm sm:text-lg font-extrabold mt-1 tabular-nums ${s.tone}`} dir="ltr">
                  {money(s.value)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Balances + month to date */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className={`rounded-xl border p-3 ${ledger.cashBalance < 0 ? "bg-red-50 border-red-200" : "bg-gray-50 border-gray-200"}`}>
            <p className="flex items-center gap-1.5 text-[10px] font-bold text-gray-500 uppercase tracking-wide">
              <Wallet size={11} /> Cash in hand
            </p>
            <p className={`text-base sm:text-xl font-extrabold mt-0.5 tabular-nums ${ledger.cashBalance < 0 ? "text-red-600" : "text-gray-900"}`} dir="ltr">
              PKR {money(ledger.cashBalance)}
            </p>
            <p className="text-[10px] text-gray-400 mt-0.5 tabular-nums" dir="ltr">Bank PKR {money(ledger.bankBalance)}</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
            <p className="flex items-center gap-1.5 text-[10px] font-bold text-gray-500 uppercase tracking-wide">
              <CalendarDays size={11} /> This month
            </p>
            <p className="text-base sm:text-xl font-extrabold text-gray-900 mt-0.5 tabular-nums" dir="ltr">
              PKR {money(mtd.sold)}
            </p>
            <p className="text-[10px] text-gray-400 mt-0.5 tabular-nums" dir="ltr">
              {mtd.bills} bills · {money(mtd.credit)} on credit
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export { DailySalePanel };
