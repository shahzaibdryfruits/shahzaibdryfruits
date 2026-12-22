# Actual costs, profit and stock value

Enter **Actual purchase rate** separately for per-unit and bulk stock in Add/Edit Product, or when restocking. Rates are PKR per one unit of the corresponding stock bucket (per kg for kilogram stock, per bag for bag stock). **Stock Value & Zakat** also offers a quick rate editor that only writes costs and does not replace stock quantities.

An empty rate means unknown. An explicit zero means a free item. Existing purchase-history entries remain a reference log; they do not automatically set these rates.

## Profit reports

Open **Reports → Profit reports** for today, the current month, the last six calendar months including the current month, or the current calendar year to date. The date range is shown explicitly. Sale dates and profit ranges use Pakistan time.

Gross product profit is known-cost product revenue after discounts, minus the captured purchase costs. It includes credit sales when the goods are sold. It excludes old loan balances, loan repayments, tax, extra bill charges and operating expenses. It is not net business profit after store expenses.

- Each new receipt item captures `unitCost` from `actualPrice` or `actualCottonPrice` at checkout.
- Receipt `finance` stores `netGoodsSales`, `costOfGoods`, `grossProfit`, `unvaluedSales`, `unvaluedLines` and `trackedBillCount`.
- Sales update existing daily, monthly and yearly summary collections in the same Firestore batch as the receipt and stock movements. These totals survive receipt archival and do not depend on the limited receipt listener.
- Discounts are allocated across products in proportion to their selling amounts.
- Bill corrections retain original costs for existing product/stock-kind combinations and use current costs for newly added products or stock kinds. Only the difference is applied to the original bill's report period.
- Returns reverse the actual refund and the original captured purchase cost on the return date. The existing return flow refunds the original unit price, so a discounted sale that is refunded in full can produce a loss equal to the over-refund.
- Missing costs are excluded from profit and clearly reported. Older bills are detected using the difference between summary `billCount` and `trackedBillCount`. Returns against untracked older bills increment `untrackedReturns`, rather than introducing an unmatched negative profit.

Adding a cost today does not reconstruct an older purchase cost. Historical costs cannot be backfilled accurately without additional purchase records. Editing an older bill starts tracking its corrected figures with its unknown costs still flagged.

CSV exports include period totals and coverage information. The previous cash-collection reports remain available in their own view.

## Stock value

Current stock value is remaining quantity multiplied by the current actual purchase rate. Unit and bulk stock are independent quantities and are each counted once. The main total always covers the full stock list; filters only affect the displayed rows. Products without stock are omitted. Missing-cost stock is excluded from the known total and can be reviewed with one click.

This is a current-rate valuation, not FIFO or weighted-average inventory accounting. Changing a rate revalues remaining stock and affects future sales; past sale costs stay saved on their bills. Exports leave unknown costs empty.

## Zakat estimate

The calculator defaults to market/selling value using a selected selling tier. Actual purchase cost is also available as a clearly labelled planning estimate. Islamic Relief's [Zakat guidance](https://islamic-relief.org/zakat-faq/) uses market value for business stock.

The user enters cash/bank balances, recoverable receivables, other Zakatable assets, deductible liabilities and a current Nisab threshold in PKR. There is no hardcoded metal price. The calculator requires the user to confirm the lunar-year condition and blocks an estimate when required stock rates are missing or amounts are invalid.

When eligible, the estimate is 2.5% of the full net Zakatable amount, rather than only the portion above Nisab. Below the entered threshold, the estimate is zero. Inputs remain available when switching between the stock and Zakat tabs during the visit; they are not saved as a paid-Zakat record.

## Verification

Run `node --test tests/*.test.mjs` and `npm run build`. `tests/finance.test.mjs` covers cost validation, tiers, bulk and fractional sales, discounts, unknown costs, losses, bill corrections, returns, independent stock buckets, Zakat eligibility and Pakistan date boundaries.
