import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLoanStatement } from '../src/app/utils/loanStatement.js';
import { buildLoanStatementView, filterLoanHistory, statementDateKey, statementRange, currentLoanBalance } from '../src/app/utils/loanStatementRange.js';
import { loanStatementMessage, prepareLoanStatementShare } from '../src/app/utils/loanStatementText.js';

const en = JSON.parse(readFileSync(new URL('../src/locales/en/loans.json', import.meta.url)));
const tr = key => en[key] || key;
const customer = {
  id: 'customer-test', name: 'Test Customer', remainingLoan: 1500, totalPaid: 200,
  bills: [
    { id: 'feb-loan', type: 'Loan Added', date: '2026-02-01', amountAdded: 300, notes: 'outside-after' },
    { id: 'return', type: 'Return', date: '2026-01-20', loanAdjustment: 100 },
    { id: 'payment', type: 'Payment', date: '2026-01-15', paid: 200 },
    { id: 'sale', billNumber: 101, date: '2026-01-10', total: 1500, previousBalance: 1000, remaining: 1500 },
    { id: 'opening-loan', type: 'Loan Added', date: '2026-01-01', amountAdded: 1000, notes: 'outside-before' }
  ]
};

test('date range includes both boundaries with opening/closing balances and only the selected totals', () => {
  const before = JSON.stringify(customer);
  const view = buildLoanStatementView(customer, { start: '2026-01-10', end: '2026-01-20' });
  assert.equal(view.opening, 1000);
  assert.equal(view.closing, 1200);
  assert.equal(view.currentBalance, 1500);
  assert.equal(view.estimated, false);
  assert.deepEqual(view.rows.map(row => row.date), ['2026-01-10', '2026-01-15', '2026-01-20']);
  assert.deepEqual(view.rows.map(row => row.balance), [1500, 1300, 1200]);
  assert.deepEqual(view.totals, { purchased: 500, loanGiven: 0, paid: 200, returned: 100, bills: 1 });
  assert.deepEqual(filterLoanHistory(customer.bills, { start: '2026-01-10', end: '2026-01-20' }).map(entry => entry.id), ['return', 'payment', 'sale']);
  assert.equal(JSON.stringify(customer), before);
});

test('open ranges, one-day ranges, empty periods and the full-history default retain valid balances', () => {
  assert.equal(buildLoanStatementView(customer, { end: '2026-01-15' }).closing, 1300);
  assert.equal(buildLoanStatementView(customer, { start: '2026-01-20' }).opening, 1300);
  assert.equal(buildLoanStatementView(customer, { start: '2026-01-20' }).closing, 1500);
  const oneDay = buildLoanStatementView(customer, { start: '2026-01-15', end: '2026-01-15' });
  assert.equal(oneDay.rows.length, 1);
  assert.equal(oneDay.opening, 1500);
  assert.equal(oneDay.closing, 1300);
  const empty = buildLoanStatementView(customer, { start: '2026-01-21', end: '2026-01-31' });
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.closing, 1200);
  assert.equal(empty.opening, 1200);
  const full = buildLoanStatementView(customer);
  assert.equal(full.filtered, false);
  assert.deepEqual(full.rows, buildLoanStatement(customer).rows);
});

test('backdated entries use effective dates for the range without changing the existing posting-order replay', () => {
  const backdated = { remainingLoan: 120, bills: [
    { id: 'backdated-pay', type: 'Payment', date: '2026-01-05', paid: 30 },
    { id: 'later', type: 'Loan Added', date: '2026-01-10', amountAdded: 100 },
    { id: 'first', type: 'Loan Added', date: '2026-01-01', amountAdded: 50 }
  ] };
  assert.deepEqual(buildLoanStatementView(backdated).rows.map(row => row.balance), [50, 150, 120]);
  const filtered = buildLoanStatementView(backdated, { start: '2026-01-05', end: '2026-01-10' });
  assert.equal(filtered.opening, 50);
  assert.deepEqual(filtered.rows.map(row => row.balance), [20, 120]);
});

test('a part-paid bill keeps its sale and payment together; deleted entries never affect period totals', () => {
  const account = { remainingLoan: 75, bills: [
    { id: 'deleted', type: 'Payment', date: '2026-01-10', paid: 999, deletedAt: 'now' },
    { id: 'bill', date: '2026-01-10', total: 110, previousBalance: 0, remaining: 75 }
  ] };
  const view = buildLoanStatementView(account, { start: '2026-01-10', end: '2026-01-10' });
  assert.equal(view.rows.length, 2);
  assert.equal(view.totals.purchased, 110);
  assert.equal(view.totals.paid, 35);
  assert.equal(view.closing, 75);
});

test('calendar validation rejects invalid dates and compares timestamped history in Pakistan time', () => {
  assert.equal(statementDateKey('2026-12-31T18:59:59Z'), '2026-12-31');
  assert.equal(statementDateKey('2026-12-31T19:00:00Z'), '2027-01-01');
  assert.equal(statementDateKey('31/12/2026'), '2026-12-31');
  assert.equal(statementDateKey('2026-02-30'), '');
  assert.equal(statementDateKey('2026-02-30T10:00:00Z'), '');
  for (const range of [{ start: '2026-02-30' }, { end: 'bad' }, { start: '2026-01-20', end: '2026-01-10' }]) {
    assert.ok(statementRange(range).error);
    assert.throws(() => buildLoanStatementView(customer, range), RangeError);
    assert.throws(() => filterLoanHistory(customer.bills, range), RangeError);
  }
  const entries = [{ date: '2026-12-31T18:59:59Z' }, { date: '2026-12-31T19:00:00Z' }];
  assert.equal(filterLoanHistory(entries, { end: '2026-12-31' }).length, 1);
});

test('undated and unreconciled legacy records are flagged, never assigned to an invented range date', () => {
  const legacy = { remainingLoan: 650, bills: [
    { id: 'dated', type: 'Loan Added', date: '2026-01-10', amountAdded: 100 },
    { id: 'undated', type: 'Loan Added', date: '', amountAdded: 500 }
  ] };
  const view = buildLoanStatementView(legacy, { start: '2026-01-01', end: '2026-01-31' });
  assert.equal(view.estimated, true);
  assert.equal(view.undatedRows, 1);
  assert.equal(view.rows.length, 1);
  assert.equal(view.closing, 100);
  assert.equal(view.currentBalance, 650);
  assert.equal(view.rows.some(row => row.key === 'reconciliation'), false);
  const cents = buildLoanStatementView({ remainingLoan: 100.25, bills: [{ id: 'cost', type: 'Loan Added', date: '2026-01-10', amountAdded: 100 }] }, { end: '2026-01-31' });
  assert.equal(cents.estimated, true, 'even a sub-rupee unexplained adjustment must be flagged');
  assert.match(loanStatementMessage({ customer: legacy, storeInfo: { name: 'Shop' }, t: tr, dateRange: { end: '2026-01-31' } }), /dated history only/);
});

test('shared captions use exactly the selected totals; balance-only output uses current debt and has no history totals', () => {
  const props = { customer, storeInfo: { name: 'Test Shop' }, t: tr, now: new Date('2026-12-25T09:00:00Z') };
  const text = loanStatementMessage({ ...props, dateRange: { start: '2026-01-10', end: '2026-01-20' } });
  assert.match(text, /Period: 2026-01-10 — 2026-01-20/);
  assert.match(text, /Total Purchased: PKR 500/);
  assert.match(text, /Closing balance: PKR 1,200/);
  assert.match(text, /Current remaining amount: PKR 1,500/);
  assert.match(text, /10\/01\/26 · Bill #101/);
  assert.match(text, /15\/01\/26 · Payment/);
  assert.match(text, /20\/01\/26 · Return/);
  assert.match(text, /Amount: − 200 PKR · Balance: PKR 1,300/);
  assert.doesNotMatch(text, /outside-before|outside-after|01\/02\/26/);
  assert.doesNotMatch(text, /Loan Given:/);
  const balance = loanStatementMessage({ ...props, balanceOnly: true, dateRange: { start: 'invalid' } });
  assert.match(balance, /Current remaining amount: PKR 1,500/);
  assert.doesNotMatch(balance, /Total Paid|Total Purchased|Opening|Closing|Period:|Bill #/);
  assert.equal(currentLoanBalance({ remainingLoan: 0 }), 0);
  assert.equal(currentLoanBalance({ remainingLoan: -50 }), 0);
});

test('a shared statement freezes the account, date range, shop details and statement date together', () => {
  const account = structuredClone(customer);
  const range = { start: '2026-01-10', end: '2026-01-20' };
  const storeInfo = { name: 'Original Shop' };
  const printerSettings = { header: 'Original Header' };
  const share = prepareLoanStatementShare({ customer: account, storeInfo, printerSettings, dateRange: range, t: tr, now: new Date('2026-12-25T09:00:00Z') });
  account.remainingLoan = 9999;
  account.bills[1].loanAdjustment = 999;
  account.bills.push({ type: 'Loan Added', amountAdded: 5000, date: '2026-01-12' });
  range.end = '2026-02-28';
  storeInfo.name = 'Changed Shop';
  printerSettings.header = 'Changed Header';
  assert.equal(share.snapshot.customer.remainingLoan, 1500);
  assert.equal(share.snapshot.customer.bills.length, 5);
  assert.equal(share.snapshot.customer.bills[1].loanAdjustment, 100);
  assert.equal(share.snapshot.dateRange.end, '2026-01-20');
  assert.equal(share.snapshot.storeInfo.name, 'Original Shop');
  assert.equal(share.snapshot.printerSettings.header, 'Original Header');
  assert.equal(share.snapshot.statementDate, new Date('2026-12-25T09:00:00Z').toLocaleDateString('en-PK'));
  assert.equal(share.message, loanStatementMessage({ ...share.snapshot, t: tr, now: new Date('2026-12-25T09:00:00Z') }));
});

test('detailed WhatsApp statements include only visible ledger rows and translate Urdu payment/loan labels', () => {
  const ur = JSON.parse(readFileSync(new URL('../src/locales/ur/loans.json', import.meta.url)));
  const account = { remainingLoan: 75, bills: [
    { id: 'deleted-private', date: '2026-01-10', type: 'Payment', paid: 999, deletedAt: 'now', notes: 'deleted-audit-note' },
    { id: 'bill', date: '2026-01-10', billNumber: 55, total: 110, remaining: 75, corrections: [{ reason: 'private-correction' }], transferHistory: [{ note: 'private-transfer' }] }
  ] };
  const text = loanStatementMessage({ customer: account, storeInfo: { name: 'Shop' }, dateRange: { start: '2026-01-10', end: '2026-01-10' }, t: key => ur[key] || key });
  assert.match(text, /بل پر وصولی/);
  assert.match(text, /55/);
  assert.match(text, /75/);
  assert.doesNotMatch(text, /deleted-audit-note|private-correction|private-transfer|999/);
});

test('thermal statement markup omits out-of-range entries and balance-only markup omits every history section', async t => {
  const { createServer } = await import('vite');
  const { default: react } = await import('@vitejs/plugin-react');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  t.after(() => server.close());
  const { LoanStatementBody } = await server.ssrLoadModule('/src/app/components/common/LoanStatement.jsx');
  const props = { customer, storeInfo: { name: 'Test Shop' }, printerSettings: {}, t: tr, dateRange: { start: '2026-01-10', end: '2026-01-20' } };
  const html = renderToStaticMarkup(createElement(LoanStatementBody, props));
  assert.match(html, /Bill #101/);
  assert.match(html, /Opening balance/);
  assert.match(html, /Closing balance/);
  assert.doesNotMatch(html, /outside-before|outside-after/);
  const balance = renderToStaticMarkup(createElement(LoanStatementBody, { ...props, balanceOnly: true }));
  assert.match(balance, /Current remaining amount/);
  assert.match(balance, /1,500/);
  assert.doesNotMatch(balance, /Account History|Bill #101|Total Purchased|Total Paid|Opening balance|Closing balance|Period/);
  const ur = JSON.parse(readFileSync(new URL('../src/locales/ur/loans.json', import.meta.url)));
  const urdu = renderToStaticMarkup(createElement(LoanStatementBody, { ...props, balanceOnly: true, isRTL: true, t: key => ur[key] || key }));
  assert.match(urdu, /dir="rtl"/);
  assert.match(urdu, /موجودہ بقایا رقم/);
});
