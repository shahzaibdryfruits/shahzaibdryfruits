import { useApp } from "../../context/AppContext.jsx";
import { Banknote, Smartphone, Clock } from "lucide-react";

const money = (v) => (Number(v) || 0).toLocaleString();

/**
 * How a bill gets settled: any mix of cash, online and loan.
 *
 * Modelled as AMOUNTS rather than a "payment method" list. The combinations a
 * counter actually needs — all cash, all online, half cash half loan, half
 * online half loan, half cash half online — are offered below as one-tap
 * presets, but they're just shortcuts that fill these two numbers. Anything the
 * presets don't cover (700 cash + 300 online, a three-way split, 90/10) is
 * typed directly, and whatever is left unpaid becomes the customer's loan.
 *
 * `dueNow` is the bill total less anything already settled from store credit.
 */
function PaymentTenders({ cashAmount, setCashAmount, onlineAmount, setOnlineAmount, dueNow, remaining, change, compact = false }) {
  const { t } = useApp();
  const cash = Number(cashAmount) || 0;
  const online = Number(onlineAmount) || 0;
  const paid = cash + online;

  const half = Math.round((dueNow / 2) * 100) / 100;
  const set = (c, o) => {
    setCashAmount(c > 0 ? String(c) : "");
    setOnlineAmount(o > 0 ? String(o) : "");
  };

  // Named for what the cashier says out loud, not for the data shape.
  const presets = [
    { key: "cash", label: "All cash", onClick: () => set(dueNow, 0) },
    { key: "online", label: "All online", onClick: () => set(0, dueNow) },
    { key: "loan", label: "All loan", onClick: () => set(0, 0) },
    { key: "half-cash-loan", label: "½ cash · ½ loan", onClick: () => set(half, 0) },
    { key: "half-online-loan", label: "½ online · ½ loan", onClick: () => set(0, half) },
    { key: "half-cash-online", label: "½ cash · ½ online", onClick: () => set(half, dueNow - half) }
  ];

  const isActive = (key) => {
    if (dueNow <= 0) return false;
    switch (key) {
      case "cash": return cash === dueNow && online === 0;
      case "online": return online === dueNow && cash === 0;
      case "loan": return paid === 0;
      case "half-cash-loan": return cash === half && online === 0;
      case "half-online-loan": return online === half && cash === 0;
      case "half-cash-online": return cash === half && online === dueNow - half;
      default: return false;
    }
  };

  const pad = compact ? "py-2.5" : "py-3";

  return (
    <div className="space-y-2.5">
      <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide">
        {t("paidAmount") || "Payment"} (PKR)
      </label>

      {/* One tap for the common splits; the fields below stay editable for
          anything else, so the presets never become a cage. */}
      <div className="flex flex-wrap gap-1.5">
        {presets.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={p.onClick}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
              isActive(p.key)
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-white text-gray-600 border-gray-200 hover:border-emerald-300 hover:text-emerald-700"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <span className="flex items-center gap-1 text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
            <Banknote size={11} /> Cash
          </span>
          <input
            type="number" min="0" step="any" dir="ltr" inputMode="decimal"
            value={cashAmount}
            onChange={(e) => setCashAmount(e.target.value)}
            placeholder="0"
            className={`w-full px-3 ${pad} border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all font-mono`}
          />
        </div>
        <div>
          <span className="flex items-center gap-1 text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
            <Smartphone size={11} /> Online
          </span>
          <input
            type="number" min="0" step="any" dir="ltr" inputMode="decimal"
            value={onlineAmount}
            onChange={(e) => setOnlineAmount(e.target.value)}
            placeholder="0"
            className={`w-full px-3 ${pad} border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all font-mono`}
          />
        </div>
      </div>

      {/* Always visible once anything is due: the cashier must be able to see
          what is going on the customer's account before pressing Checkout. */}
      {dueNow > 0 && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 space-y-1 text-xs">
          <div className="flex justify-between text-gray-500">
            <span>Paying now</span>
            <span className="font-bold tabular-nums text-gray-700" dir="ltr">PKR {money(paid)} / {money(dueNow)}</span>
          </div>
          {remaining > 0 && (
            <div className="flex justify-between text-red-600 font-bold">
              <span className="flex items-center gap-1"><Clock size={11} /> Goes on loan</span>
              <span className="tabular-nums" dir="ltr">PKR {money(remaining)}</span>
            </div>
          )}
          {change > 0 && (
            <div className="flex justify-between text-emerald-700 font-bold">
              <span>{t("changeToReturn") || "Change to return"}</span>
              <span className="tabular-nums" dir="ltr">PKR {money(change)}</span>
            </div>
          )}
          {remaining === 0 && change === 0 && paid > 0 && (
            <div className="flex justify-between text-emerald-700 font-bold">
              <span>Settled in full</span>
              <span className="tabular-nums" dir="ltr">PKR {money(paid)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export { PaymentTenders };
