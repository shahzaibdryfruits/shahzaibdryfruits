import test from "node:test";
import assert from "node:assert/strict";
import { actualCost, productCost, saleFinance, financeDifference, returnFinance, editedItemCost, inventoryValuation, zakatEstimate, reportPeriod, monthlyFinanceSummary } from "../src/app/utils/finance.js";

test("unknown costs stay distinct from explicit zero and malformed rates", () => {
  for (const v of [null, undefined, "", " ", -1, "bad", Infinity, NaN]) assert.equal(actualCost(v), null);
  assert.equal(actualCost("0"), 0);
  assert.equal(actualCost("150.25"), 150.25);
  assert.equal(productCost({ actualPrice: 150, actualCottonPrice: 2000 }, "cotton"), 2000);
});

test("profits use actual selling prices across tiers, bulk and fractional quantities", () => {
  const result = saleFinance([{ qty: 1, price: 200, unitCost: 150 }, { qty: 2, price: 190, unitCost: 150 }, { qty: 0.25, price: 400, unitCost: 300 }, { qty: 2, price: 2000, unitCost: 1800 }]);
  assert.deepEqual(result, { netGoodsSales: 4680, costOfGoods: 4125, grossProfit: 555, unvaluedSales: 0, unvaluedLines: 0, trackedBillCount: 1 });
});

test("discounts are proportional and unknown cost lines never count as pure profit", () => {
  assert.deepEqual(saleFinance([{ qty: 2, price: 200, unitCost: 150 }, { qty: 1, price: 100, unitCost: null }], 50), { netGoodsSales: 450, costOfGoods: 300, grossProfit: 60, unvaluedSales: 90, unvaluedLines: 1, trackedBillCount: 1 });
  assert.equal(saleFinance([{ qty: 1, price: 100, unitCost: 150 }]).grossProfit, -50);
  assert.equal(saleFinance([{ qty: 1, price: 100, unitCost: 150 }], 200).grossProfit, -150);
  assert.equal(saleFinance([{ qty: 1, price: 100, unitCost: 0 }]).grossProfit, 100);
});

test("bill corrections preserve costs and apply only the financial difference", () => {
  const original = [{ productId: "p", qty: 2, price: 200, unitCost: 150 }];
  const products = [{ id: "p", actualPrice: 175, actualCottonPrice: 1800 }, { id: "new", actualPrice: 40 }];
  assert.equal(editedItemCost({ productId: "p", kind: "piece" }, original, products), 150);
  assert.equal(editedItemCost({ productId: "p", kind: "cotton" }, original, products), 1800);
  assert.equal(editedItemCost({ productId: "new" }, original, products), 40);
  assert.equal(editedItemCost({ productId: "p" }, [{ productId: "p", qty: 2 }], products), null);
  const next = saleFinance([{ ...original[0], qty: 3 }], 30);
  const delta = financeDifference(next, saleFinance(original));
  assert.equal(delta.grossProfit, 20);
  assert.equal(delta.netGoodsSales, 170);
  assert.equal(delta.costOfGoods, 150);
  assert.equal(delta.trackedBillCount, 0);
});

test("returns reverse original cost and actual refund, retaining negative profit for over-refunds", () => {
  const original = saleFinance([{ qty: 2, price: 200, unitCost: 150 }], 40);
  const returned = returnFinance([{ qty: 2, lineRefund: 400, unitCost: 150 }]);
  assert.equal(returned.costOfGoods, -300);
  assert.equal(returned.grossProfit, -100);
  assert.equal(original.grossProfit + returned.grossProfit, -40);
  assert.equal(returnFinance([{ qty: 1, lineRefund: 100 }]).grossProfit, 0);
  assert.equal(returnFinance([{ qty: 1, lineRefund: 100 }]).unvaluedSales, -100);
  assert.equal(returnFinance([{ qty: 1, lineRefund: 100 }]).unvaluedLines, 1, "a costless return in a later month must flag that month's report as incomplete");
});

test("stock value counts unit and bulk stock independently and excludes unknown cost", () => {
  const result = inventoryValuation([
    { id: "p", stock: 2.5, itemQuantity: 99, cottonStock: 3, cottonQuantity: 50, actualPrice: 150, actualCottonPrice: 1000, standardPrice: 200, standardCottonPrice: 1500 },
    { id: "missing", stock: 4, actualPrice: null, standardPrice: 100 },
    { id: "zero", stock: 2, actualPrice: 0, standardPrice: 0 },
    { id: "out", stock: 0, cottonQuantity: 0, actualPrice: 500 }
  ]);
  assert.equal(result.rows.length, 4);
  assert.equal(result.costValue, 3375);
  assert.equal(result.marketValue, 5400);
  assert.equal(result.missingCosts, 1);
  assert.equal(result.missingMarketPrices, 1);
  assert.equal(inventoryValuation([{ id: "legacy", itemQuantity: 3, cottonQuantity: 2, actualPrice: 10, actualCottonPrice: 100 }]).costValue, 230);
});

test("Zakat uses full net assets once eligible, not only the excess over Nisab", () => {
  const input = { stockValue: 100000, cash: 50000, receivables: 20000, otherAssets: 10000, liabilities: 30000, nisab: 100000, lunarYearComplete: true };
  assert.deepEqual(zakatEstimate(input), { netAssets: 150000, ready: true, eligible: true, zakat: 3750 });
  assert.equal(zakatEstimate({ ...input, nisab: 150000 }).zakat, 3750);
  assert.equal(zakatEstimate({ ...input, nisab: 150001 }).eligible, false);
  assert.equal(zakatEstimate({ ...input, lunarYearComplete: false }).ready, false);
  assert.equal(zakatEstimate({ ...input, nisab: "" }).ready, false);
  assert.equal(zakatEstimate({ ...input, liabilities: 500000 }).netAssets, 0);
});

test("report windows respect Pakistan midnight, leap years and year boundaries", () => {
  const now = new Date("2026-12-31T19:30:00Z");
  assert.deepEqual(reportPeriod("today", now).keys, ["2027-01-01"]);
  assert.deepEqual(reportPeriod("sixMonths", now).keys, ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"]);
  assert.equal(reportPeriod("year", now).start, "2027-01-01");
  assert.equal(reportPeriod("month", new Date("2024-02-29T10:00:00Z")).keys.length, 29);
});

test("monthly dashboard sales and profit use the billed tier and saved cost, independently of collections", () => {
  const finance = saleFinance([
    { category: "gold", qty: 2.5, price: 110, unitCost: 100 },
    { category: "premium", qty: 2, price: 105, unitCost: 100 },
    { category: "standard", qty: 1, price: 102, unitCost: 100 }
  ]);
  const summary = monthlyFinanceSummary([{ period: "2026-12", ...finance, billCount: 1, revenue: 99999 }, { period: "2026-11", grossProfit: 50000 }], new Date("2026-12-25T08:00:00Z"));
  assert.equal(summary.netGoodsSales, 587);
  assert.equal(summary.costOfGoods, 550);
  assert.equal(summary.grossProfit, 37);
  assert.equal(summary.incomplete, false);
  assert.equal(saleFinance([{ qty: 1, price: 110, unitCost: 100 }]).grossProfit, 10);
  assert.equal(saleFinance([{ qty: 1, price: 110, unitCost: 10 }]).grossProfit, 100);
});

test("monthly dashboard preserves losses and return reversals and flags unknown/legacy profit", () => {
  const sale = saleFinance([{ qty: 2, price: 110, unitCost: 100 }], 20);
  const returned = returnFinance([{ qty: 1, lineRefund: 110, unitCost: 100 }]);
  const row = Object.fromEntries(Object.keys(sale).map(key => [key, (sale[key] || 0) + (returned[key] || 0)]));
  const now = new Date("2026-12-25T08:00:00Z");
  const summary = monthlyFinanceSummary([{ period: "2026-12", ...row, billCount: 1 }], now);
  assert.equal(summary.netGoodsSales, 90);
  assert.equal(summary.costOfGoods, 100);
  assert.equal(summary.grossProfit, -10);
  for (const incomplete of [{ unvaluedLines: 1 }, { billCount: 2, trackedBillCount: 1 }, { untrackedReturns: 1 }]) {
    assert.equal(monthlyFinanceSummary([{ period: "2026-12", ...incomplete }], now).incomplete, true);
  }
  assert.equal(monthlyFinanceSummary([{ period: "2026-12", ...saleFinance([{ qty: 1, price: 110, unitCost: null }]), billCount: 1 }], now).grossProfit, 0);
});

test("monthly dashboard rolls into the Pakistan calendar month even before UTC midnight", () => {
  const rows = [{ period: "2026-12", grossProfit: 12 }, { period: "2027-01", grossProfit: 31 }];
  assert.equal(monthlyFinanceSummary(rows, new Date("2026-12-31T18:59:59Z")).grossProfit, 12);
  assert.equal(monthlyFinanceSummary(rows, new Date("2026-12-31T19:00:00Z")).grossProfit, 31);
  assert.equal(monthlyFinanceSummary([], new Date("2026-12-31T19:00:00Z")).netGoodsSales, 0);
});
