import test from 'node:test';
import assert from 'node:assert/strict';
import { billNumberToken, billNumberValues, receiptMatchesSearch, exactReceiptNumber, mergeReceiptResults, watchReceiptMatches, isSaleHistoryEntry, resolveCustomerReceipt } from '../src/app/utils/receiptLookup.js';
import { receiptFromDoc } from '../src/app/utils/receiptRecord.js';

test('receipt-number searches normalize printed labels and English, Urdu and Arabic digits', () => {
  for (const value of ['7410', '#7410', 'Bill #7410', 'Receipt no. 7410', 'Receipt number: 7410', 'بل نمبر ۷۴۱۰', 'رسید نمبر ٧٤١٠', '#7,410', '  \u200f7410  ']) assert.equal(billNumberToken(value), '7410', value);
  for (const value of ['Ali', '2026-12-25', '+923001234567', 'bill', '99999999999999999999']) assert.equal(billNumberToken(value), '', value);
  assert.deepEqual(billNumberValues('7410'), [7410, '7410']);
  assert.deepEqual(billNumberValues('07410'), [7410, '07410', '7410']);
});

test('an exact older bill outside the latest 500 is included first without duplicating live results', () => {
  const recent = Array.from({ length: 500 }, (_, i) => ({ id: `recent-${i}`, billNumber: 8000 + i, customerName: 'Customer' }));
  recent.push({ id: 'partial', billNumber: 74101, customerName: 'Partial' });
  const archived = { id: 'older-doc', billNumber: 7410, customerName: 'Old Customer', date: '2025-01-01' };
  assert.equal(recent.some(row => receiptMatchesSearch(row, '7410') && exactReceiptNumber(row, '7410')), false);
  const rows = mergeReceiptResults(recent, [archived, archived], 'Bill #7410').filter(row => receiptMatchesSearch(row, 'Bill #7410'));
  assert.deepEqual(rows.map(row => row.id), ['older-doc', 'partial']);
  assert.equal(receiptMatchesSearch({ customerName: 'ALI', date: '2026-12-25' }, 'ali'), true);
  assert.equal(receiptMatchesSearch({ date: '2026-12-25' }, '2026-12'), true);
  assert.equal(receiptMatchesSearch({ customerPhone: '03001234567' }, '0300123'), true);
  assert.equal(receiptMatchesSearch({ id: '7410', billNumber: null }, '#7410'), true);
});

test('lookup updates override stale rows and soft-deleted bills stay out of search', () => {
  const before = [{ id: 'bill', billNumber: 7410, total: 100 }];
  assert.equal(mergeReceiptResults(before, [{ ...before[0], total: 200 }], '7410')[0].total, 200);
  assert.equal(mergeReceiptResults(before, [{ ...before[0], deletedAt: 'now' }], '7410').length, 0);
});

test('archive subscriptions use exact numeric/string values and a document ID, report errors, and ignore late callbacks', () => {
  const calls = [];
  const states = [];
  let stopped = 0;
  const subscribe = (kind, value, next, error) => { calls.push({ kind, value, next, error }); return () => stopped++; };
  const stop = watchReceiptMatches('7410', { watchNumber: (...args) => subscribe('number', ...args), watchId: (...args) => subscribe('id', ...args) }, state => states.push(state));
  assert.deepEqual(calls.map(({ kind, value }) => [kind, value]), [['number', 7410], ['number', '7410'], ['id', '7410']]);
  calls[0].next([{ id: 'old', billNumber: 7410 }]);
  assert.equal(states.at(-1).pending, true);
  calls[1].next([{ id: 'old', billNumber: '7410' }]);
  calls[2].error(new Error('offline'));
  assert.equal(states.at(-1).pending, false);
  assert.equal(states.at(-1).failed, true);
  assert.equal(states.at(-1).receipts.length, 1);
  const count = states.length;
  stop();
  calls[0].next([]);
  assert.equal(stopped, 3);
  assert.equal(states.length, count);
});

test('the shared receipt reader keeps costs, charges, dates, contact and legacy tender data intact', () => {
  const row = receiptFromDoc('old-doc', { billNumber: '7410', date: '2025-01-01', customerId: 'customer', customerName: 'Ali', total: 500, previousBalance: 200, paid: 100, paymentMethod: 'bank', expense: 20, expenseLabel: 'Delivery', items: [{ name: 'Rice', qty: 2, price: 100, unitCost: 80 }], remainingItems: [{ name: 'Pending goods' }], createdAt: { toDate: () => new Date('2025-01-01T10:00:00Z') } });
  assert.equal(row.id, 'old-doc');
  assert.equal(row.billNumber, '7410');
  assert.equal(row.netSubtotal, 300);
  assert.equal(row.onlinePaid, 100);
  assert.equal(row.cashPaid, 0);
  assert.deepEqual(row.expenses, [{ label: 'Delivery', amount: 20 }]);
  assert.equal(row.items[0].unitCost, 80);
  assert.equal(row.createdAt, '2025-01-01T10:00:00.000Z');
  assert.equal(row.remainingItems.length, 1);
  assert.equal(row.deletedAt, null);
});

test('a loan-history receipt loads the original document with the exact financial breakdown and customer contact', async () => {
  const customer = { id: 'customer', name: 'Ali', phone: '03001234567' };
  const entry = { id: 'old-doc', billNumber: 7410, total: 999 };
  const original = { id: 'old-doc', billNumber: 7410, customerId: 'customer', total: 250, tax: 20, borrowDeduction: 50, remaining: 100, items: [{ name: 'Rice', qty: 2, price: 100 }], remainingItems: [{ name: 'Pending' }] };
  const before = JSON.stringify(original);
  const result = await resolveCustomerReceipt(customer, entry, { getById: async id => { assert.equal(id, 'old-doc'); return original; }, findNumber: async () => { throw Error('unexpected lookup'); } });
  assert.equal(result.total, 250, 'the original receipt, not the abbreviated history, is used');
  assert.equal(result.tax, 20);
  assert.equal(result.borrowDeduction, 50);
  assert.equal(result.customerPhone, customer.phone);
  assert.deepEqual(result.items, original.items);
  assert.equal(result.remainingItems.length, 1);
  assert.equal(JSON.stringify(original), before);
});

test('legacy history can find a saved receipt by number, but missing, deleted, transferred and ambiguous bills fail safely', async () => {
  const customer = { id: 'customer', name: 'Ali' };
  const entry = { id: 'legacy-id', billNumber: 7410 };
  const receipt = { id: 'actual-id', billNumber: '7410', customerId: 'customer', total: 500 };
  assert.equal((await resolveCustomerReceipt(customer, entry, { getById: async () => null, findNumber: async () => [receipt] })).id, 'actual-id');
  for (const [record, code] of [[{ ...receipt, deletedAt: 'now' }, 'historyReceiptDeleted'], [{ ...receipt, customerId: 'other-customer' }, 'historyReceiptMoved'], [{ ...receipt, billNumber: 7411 }, 'historyReceiptMismatch']]) {
    await assert.rejects(resolveCustomerReceipt(customer, entry, { getById: async () => record }), { code });
  }
  await assert.rejects(resolveCustomerReceipt(customer, entry, { getById: async () => null, findNumber: async () => [] }), { code: 'historyReceiptUnavailable' });
  await assert.rejects(resolveCustomerReceipt(customer, entry, { getById: async () => null, findNumber: async () => [receipt, { ...receipt, id: 'another-id' }] }), { code: 'historyReceiptAmbiguous' });
  await assert.rejects(resolveCustomerReceipt(customer, entry, { getById: async () => { throw Error('offline'); } }), /offline/);
});

test('payment, manual-loan, return and deleted entries are not treated as sale receipts', () => {
  assert.equal(isSaleHistoryEntry({ id: 'bill', items: [] }), true);
  assert.equal(isSaleHistoryEntry({ type: 'Bill' }), true);
  for (const entry of [{ type: 'Payment' }, { type: 'Loan Added' }, { type: 'Manual Loan' }, { type: 'Return' }, { deletedAt: 'now' }]) assert.equal(isSaleHistoryEntry(entry), false);
});
