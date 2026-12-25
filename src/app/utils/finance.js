// A missing cost is unknown, never a free product. Zero is an explicit valid cost.
export function actualCost(value) {
  if (value == null || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function productCost(product, kind = "piece") {
  return actualCost(kind === "cotton" ? product?.actualCottonPrice : product?.actualPrice);
}

export const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const positive = (n) => Number.isFinite(Number(n)) ? Math.max(0, Number(n)) : 0;
export const FINANCE_FIELDS = ["netGoodsSales", "costOfGoods", "grossProfit", "unvaluedSales", "unvaluedLines", "trackedBillCount", "untrackedReturns"];

export function saleFinance(items, discount = 0) {
  const subtotal = items.reduce((sum, item) => sum + positive(item.price) * positive(item.qty), 0);
  const factor = subtotal > 0 ? Math.max(0, subtotal - positive(discount)) / subtotal : 0;
  let cost = 0, knownSales = 0, unknownSales = 0, unknownLines = 0;
  for (const item of items) {
    if (positive(item.qty) === 0) continue;
    const revenue = positive(item.qty) * positive(item.price) * factor;
    const rate = actualCost(item.unitCost);
    if (rate === null) { unknownSales += revenue; unknownLines += 1; }
    else { cost += rate * positive(item.qty); knownSales += revenue; }
  }
  return {
    netGoodsSales: money(subtotal * factor), costOfGoods: money(cost),
    grossProfit: money(knownSales - cost), unvaluedSales: money(unknownSales),
    unvaluedLines: unknownLines, trackedBillCount: 1
  };
}

export function financeDifference(next, previous = {}) {
  return Object.fromEntries(FINANCE_FIELDS.map((key) => [key, money((next?.[key] || 0) - (previous?.[key] || 0))]));
}

// Refunds reverse the actual refunded amount and the cost captured on the bill.
// A discounted bill can currently be refunded at its full unit price in the POS.
export function returnFinance(lines) {
  let sales = 0, cost = 0, profit = 0, unknown = 0, unknownLines = 0;
  for (const line of lines) {
    const refund = positive(line.lineRefund);
    sales -= refund;
    const rate = actualCost(line.unitCost);
    if (rate === null) { unknown -= refund; unknownLines += 1; }
    else { cost -= rate * positive(line.qty); profit -= refund - rate * positive(line.qty); }
  }
  return { netGoodsSales: money(sales), costOfGoods: money(cost), grossProfit: money(profit), unvaluedSales: money(unknown), unvaluedLines: unknownLines, trackedBillCount: 0 };
}

// Preserve the bill's original costs, even after a tier or selling price correction.
export function editedItemCost(item, originalItems, products) {
  const kind = item.kind === "cotton" ? "cotton" : "piece";
  const original = originalItems.filter((old) => old.productId === item.productId && (old.kind === "cotton" ? "cotton" : "piece") === kind);
  if (!original.length) return productCost(products.find((p) => p.id === item.productId), kind);
  if (original.some((old) => actualCost(old.unitCost) === null)) return null;
  const qty = original.reduce((sum, old) => sum + positive(old.qty), 0);
  return qty ? original.reduce((sum, old) => sum + positive(old.qty) * old.unitCost, 0) / qty : null;
}

export function inventoryValuation(products, tier = "standard") {
  const rows = products.flatMap((p) => ["piece", "cotton"].map((kind) => {
    const bulk = kind === "cotton";
    const qty = positive(bulk ? (p.cottonStock ?? p.cottonQuantity) : (p.stock ?? p.itemQuantity));
    const cost = productCost(p, kind);
    const sell = actualCost(p[`${tier}${bulk ? "CottonPrice" : "Price"}`]);
    return { id: `${p.id}|${kind}`, product: p, kind, qty, cost, sell, unit: bulk ? (p.subUnit || "Cotton") : (p.unit || "Piece"), costValue: cost === null ? null : money(qty * cost), marketValue: sell === null ? null : money(qty * sell) };
  })).filter((row) => row.qty > 0);
  return {
    rows, costValue: money(rows.reduce((sum, row) => sum + (row.costValue || 0), 0)),
    marketValue: money(rows.reduce((sum, row) => sum + (row.marketValue || 0), 0)),
    missingCosts: rows.filter((row) => row.cost === null).length,
    missingMarketPrices: rows.filter((row) => row.sell === null || row.sell === 0).length
  };
}

export function zakatEstimate({ stockValue, cash = 0, receivables = 0, otherAssets = 0, liabilities = 0, nisab, lunarYearComplete }) {
  const netAssets = money(Math.max(0, positive(stockValue) + positive(cash) + positive(receivables) + positive(otherAssets) - positive(liabilities)));
  const threshold = actualCost(nisab);
  const ready = threshold !== null && threshold > 0 && Boolean(lunarYearComplete);
  const eligible = ready && netAssets >= threshold;
  return { netAssets, ready, eligible, zakat: eligible ? money(netAssets * 0.025) : 0 };
}

export function reportPeriod(period, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [year, month, day] = today.split("-").map(Number);
  if (period === "today") return { start: today, end: today, keys: [today], daily: true };
  if (period === "month") return { start: `${today.slice(0, 7)}-01`, end: today, keys: Array.from({ length: day }, (_, i) => `${today.slice(0, 7)}-${String(i + 1).padStart(2, "0")}`), daily: true };
  const count = period === "sixMonths" ? 6 : month;
  const keys = Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - count + i, 1));
    return d.toISOString().slice(0, 7);
  });
  return { start: `${keys[0]}-01`, end: today, keys, daily: false };
}

// Read the existing period aggregates, not current product rates or the capped
// receipt list. This includes credit sales and the original cost/tier on bills.
export function monthlyFinanceSummary(summaries, now = new Date()) {
  const period = reportPeriod("month", now).start.slice(0, 7);
  const row = summaries.find((entry) => entry.period === period) || {};
  const legacyBills = Math.max(0, (Number(row.billCount) || 0) - (Number(row.trackedBillCount) || 0));
  return {
    period,
    ...Object.fromEntries(FINANCE_FIELDS.map((key) => [key, money(row[key])])),
    legacyBills,
    incomplete: (Number(row.unvaluedLines) || 0) > 0 || legacyBills > 0 || (Number(row.untrackedReturns) || 0) > 0
  };
}
