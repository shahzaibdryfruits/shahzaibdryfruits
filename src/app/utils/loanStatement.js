/**
 * Turn a customer's `bills[]` history into a running account statement:
 * every event that moved what they owe, in the order it was recorded, with the
 * balance after each one and the closing figure at the end.
 *
 * Kept free of JSX so the same rows drive the printed slip, the shared image
 * and the WhatsApp summary text — three renderings that must never disagree
 * about what the customer owes.
 */

function nonNeg(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}

/** Loan-history entry types that are not sales. Anything without a `type` is a sale bill. */
const PAYMENT = "Payment";
const RETURN = "Return";
const LOAN_ADDED = "Loan Added";
const MANUAL_LOAN = "Manual Loan";

/**
 * Rows for one history entry. A sale that was part-paid at the counter produces
 * TWO rows — the goods charged, then the money handed over — because a single
 * netted row would print a "bill total" that doesn't match the printed receipt
 * the customer is holding.
 */
function rowsForEntry(entry) {
  // A deleted payment is kept in bills[] as an audit record only — it no longer
  // moves the balance, so it has no place on the customer's statement.
  if (entry.deletedAt) return [];
  const type = entry.type || "Bill";
  const date = entry.date || "";
  const notes = entry.notes || "";

  if (type === PAYMENT) {
    const method = entry.paymentMethod ? ` (${entry.paymentMethod})` : "";
    return [{ date, label: `Payment${method}`, detail: notes, movement: -nonNeg(entry.paid) }];
  }

  if (type === RETURN) {
    const amount = nonNeg(entry.loanAdjustment ?? entry.refundTotal);
    return [{ date, label: "Return", detail: notes, movement: -amount }];
  }

  if (type === LOAN_ADDED || type === MANUAL_LOAN) {
    return [{
      date,
      label: "Loan given",
      detail: notes,
      movement: nonNeg(entry.amountAdded ?? entry.total)
    }];
  }

  // Sale bill. `total` already includes whatever the customer owed before this
  // bill, so the goods actually sold today are total − previousBalance.
  const total = nonNeg(entry.total);
  const goods = Math.max(0, total - nonNeg(entry.previousBalance));
  // What was actually knocked off the account at the counter. Derived from the
  // balance the bill closed at rather than from `paid`, so cash, online, change
  // returned and store credit are all covered by one expression.
  const settled = Math.max(0, total - nonNeg(entry.remaining));
  const reference = entry.billNumber != null
    ? `Bill #${entry.billNumber}`
    : `Bill #${String(entry.id || "").slice(0, 6)}`;

  const rows = [{ date, label: reference, detail: notes, movement: goods, billTotal: goods }];
  if (settled > 0) {
    rows.push({ date, label: "Paid on bill", detail: "", movement: -settled });
  }
  return rows;
}

/**
 * @param {object} customer  A customer record as held in AppContext.
 * @returns {{rows: Array, totals: object, closing: number, reconciled: boolean}}
 */
export function buildLoanStatement(customer) {
  const bills = Array.isArray(customer?.bills) ? customer.bills : [];
  // bills[] is newest-first — every writer unshifts. A statement reads forward,
  // and reversing (rather than sorting by `date`) keeps the order the balances
  // were actually computed in: the Pay / Add-loan forms allow back-dating, so
  // a date sort would produce a running balance that never happened.
  const ordered = [...bills].reverse();

  const totals = { purchased: 0, loanGiven: 0, paid: 0, returned: 0, bills: 0 };
  let balance = 0;
  const rows = [];

  ordered.forEach((entry, index) => {
    rowsForEntry(entry).forEach((row, part) => {
      balance += row.movement;
      if (row.billTotal != null) {
        totals.purchased += row.billTotal;
        totals.bills += 1;
      } else if (row.movement > 0) {
        totals.loanGiven += row.movement;
      } else if (row.label === "Return") {
        totals.returned += -row.movement;
      } else {
        totals.paid += -row.movement;
      }
      rows.push({ ...row, key: `${entry.id || index}-${part}`, balance });
    });
  });

  // The customer document's `remainingLoan` is what the app actually charges,
  // so it is the closing figure — full stop. When a legacy or hand-edited
  // history doesn't add up to it, say so with an explicit adjustment row rather
  // than printing a balance column that lands somewhere else.
  const closing = nonNeg(customer?.remainingLoan);
  const drift = closing - balance;
  const reconciled = Math.abs(drift) < 0.5;
  if (!reconciled) {
    rows.push({
      key: "reconciliation",
      date: "",
      label: "Adjustment",
      detail: "Opening / corrected balance",
      movement: drift,
      balance: closing
    });
  }

  return { rows, totals, closing, reconciled };
}

/** `2025-09-12` → `12/09/25`. Short enough for a 72mm roll's date column. */
export function shortDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return "—";
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1].slice(2)}`;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(parsed.getDate())}/${pad(parsed.getMonth() + 1)}/${String(parsed.getFullYear()).slice(2)}`;
}

export function signedMoney(value) {
  const number = Number(value) || 0;
  const sign = number < 0 ? "−" : "+";
  return `${sign} ${Math.abs(number).toLocaleString()}`;
}
