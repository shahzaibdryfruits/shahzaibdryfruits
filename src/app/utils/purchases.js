/**
 * Purchase (cost) history for a product.
 *
 * A shopkeeper buys the same item repeatedly at different rates — 1,000 on
 * 2 Sep, 2,000 on 10 Sep — and needs to see what a thing actually cost before
 * deciding what to sell it for. So cost is a list, not a field: every purchase
 * is kept, and "the purchase rate" is simply the most recent entry by date.
 *
 * Entries live on the product document as `purchases`. Dates are the same
 * YYYY-MM-DD keys the rest of the app uses (en-CA), which is also exactly what
 * <input type="date"> reads and writes, so no parsing is needed anywhere.
 */

// Deep enough to cover years of restocking; a guard against a runaway document
// rather than a limit anyone should ever reach. Firestore caps a document at
// 1MB and these entries are tiny, so this is very conservative.
const MAX_ENTRIES = 200;

export function todayKey() {
  return new Date().toLocaleDateString("en-CA");
}

function cleanRate(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function cleanDate(value) {
  const text = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function newId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Read side: tolerate whatever is on the document and return a clean list,
 * newest first. Entries without a usable rate or date are dropped rather than
 * rendered as "PKR 0 on —".
 */
export function normalizePurchases(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => ({
      id: String(entry?.id || newId()),
      rate: cleanRate(entry?.rate),
      date: cleanDate(entry?.date),
      // The product's selling unit at the time of purchase, so an old entry
      // still reads "per Bag" after the product is re-unitised.
      unit: String(entry?.unit || "").trim(),
      note: String(entry?.note || "").trim(),
      by: String(entry?.by || "").trim(),
      at: String(entry?.at || "")
    }))
    .filter((entry) => entry.rate > 0 && entry.date)
    // Date first so a backdated entry sorts where it belongs; `at` only breaks
    // ties between two purchases recorded on the same day.
    .sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at))
    .slice(0, MAX_ENTRIES);
}

export function latestPurchase(product) {
  return normalizePurchases(product?.purchases)[0] || null;
}

export function hasPurchaseHistory(product) {
  return normalizePurchases(product?.purchases).length > 0;
}

export function makePurchaseEntry({ rate, date, unit, note, by }) {
  return {
    id: newId(),
    rate: cleanRate(rate),
    date: cleanDate(date) || todayKey(),
    unit: String(unit || "").trim(),
    note: String(note || "").trim(),
    by: String(by || "").trim(),
    at: new Date().toISOString()
  };
}

/**
 * Returns an error message, or "" when the entry is good.
 * A future date is rejected: it is almost always a typo, and it would pin
 * itself as "the current rate" until the calendar caught up.
 */
export function validatePurchase({ rate, date }) {
  if (cleanRate(rate) <= 0) return "Enter a rate greater than 0";
  const key = cleanDate(date);
  if (!key) return "Pick a purchase date";
  if (key > todayKey()) return "Purchase date can't be in the future";
  return "";
}

export function addPurchase(list, entry) {
  return normalizePurchases([...(Array.isArray(list) ? list : []), entry]);
}

/**
 * Reconcile an edited history against whatever the product actually holds now.
 *
 * The product form replaces the whole array, so a purchase recorded at the till
 * while that form sat open would be wiped by the save. Merging by id keeps
 * those, while `removedIds` — the entries the editor deliberately deleted —
 * still get dropped, so a correction is not undone by the merge.
 */
export function mergePurchases(live, edited, removedIds = []) {
  const dropped = new Set(removedIds);
  const byId = new Map();
  for (const entry of normalizePurchases(live)) byId.set(entry.id, entry);
  for (const entry of normalizePurchases(edited)) byId.set(entry.id, entry);
  return normalizePurchases([...byId.values()].filter((entry) => !dropped.has(entry.id)));
}

export function updatePurchase(list, id, patch) {
  return normalizePurchases(
    normalizePurchases(list).map((entry) =>
      entry.id === id
        ? { ...entry, rate: cleanRate(patch.rate), date: cleanDate(patch.date) || entry.date }
        : entry
    )
  );
}

export function removePurchase(list, id) {
  return normalizePurchases(list).filter((entry) => entry.id !== id);
}

// "2026-09-10" → "10 Sep 2026". Built from the parts rather than new Date(key)
// because that parses as UTC and can slip a day behind in PKT.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function formatPurchaseDate(key, { short = false } = {}) {
  const parts = cleanDate(key).split("-");
  if (parts.length !== 3) return "";
  const month = MONTHS[Number(parts[1]) - 1] || "";
  const day = String(Number(parts[2]));
  return short ? `${day} ${month}` : `${day} ${month} ${parts[0]}`;
}

export function formatRate(value) {
  return Number(value || 0).toLocaleString();
}

/**
 * How this purchase compares with the one before it — the number a shopkeeper
 * actually reacts to when deciding a selling price.
 */
export function purchaseTrend(list) {
  const entries = normalizePurchases(list);
  if (entries.length < 2) return null;
  const [current, previous] = entries;
  const delta = current.rate - previous.rate;
  if (delta === 0) return { delta: 0, percent: 0 };
  return { delta, percent: previous.rate > 0 ? (delta / previous.rate) * 100 : 0 };
}
