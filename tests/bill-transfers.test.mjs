import test from 'node:test';
import assert from 'node:assert/strict';
import { planReceiptTransfer } from '../src/app/utils/receiptTransfer.js';
import { normalizeRemainingItems } from '../src/app/utils/remainingItems.js';
import { receiptText } from '../src/app/utils/receiptText.js';
import { buildLoanStatement } from '../src/app/utils/loanStatement.js';

const receipt = {
  id: 'bill-1', billNumber: 101, date: '2026-12-21', customerId: 'a', customerName: 'Ali',
  items: [{ productId: 'rice', name: 'Rice', qty: 2, price: 100 }],
  remainingItems: [{ name: 'Sugar', qty: 1, price: null, unit: 'kg' }],
  subtotal: 200, netSubtotal: 200, previousBalance: 100, total: 300,
  paid: 50, cashPaid: 30, onlinePaid: 20, remaining: 250, change: 0,
  whatsappConsentPhone: '923001234567', whatsappRequest: { id: 'old-request' }
};
const source = { id: 'a', name: 'Ali', totalBills: 2, totalPaid: 60, remainingLoan: 250, bills: [receipt, { id: 'old', type: 'Manual Loan', total: 100 }] };
const target = { id: 'b', name: 'Bilal', phone: '03007654321', remainingLoan: 75, totalPaid: 0, totalBills: 0, bills: [{ id: 'old-b', type: 'Manual Loan', total: 75 }] };
const options = { fromCustomerId: 'a', reason: 'Wrong customer selected' };
const plan = (r = receipt, a = source, b = target, input = options) => planReceiptTransfer(r, a, b, input, 'Cashier', '2026-12-21T12:00:00.000Z');

test('transfer moves only this sale and payment, retaining both unrelated balances and bill identity', () => {
  const before = structuredClone({ receipt, source, target });
  const { receiptPatch, sourcePatch, targetPatch } = plan();
  assert.equal(sourcePatch.remainingLoan, 100);
  assert.equal(targetPatch.remainingLoan, 225);
  assert.equal(sourcePatch.remainingLoan + targetPatch.remainingLoan, source.remainingLoan + target.remainingLoan);
  assert.equal(receiptPatch.total, 275);
  assert.equal(receiptPatch.previousBalance, 75);
  assert.equal(sourcePatch.totalPaid, 10);
  assert.equal(targetPatch.totalPaid, 50);
  assert.deepEqual(sourcePatch.bills.map(b => b.id), ['old']);
  assert.equal(targetPatch.bills[0].id, receipt.id);
  assert.equal(targetPatch.bills[0].billNumber, 101);
  assert.deepEqual(targetPatch.bills[0].remainingItems, receipt.remainingItems);
  assert.equal(buildLoanStatement({ ...target, ...targetPatch }).closing, 225);
  assert.equal(buildLoanStatement({ ...target, ...targetPatch }).reconciled, true);
  assert.equal(buildLoanStatement({ ...source, ...sourcePatch }).reconciled, true);
  assert.deepEqual({ receipt, source, target }, before);
});

test('fully paid bills and returned change move without creating debt or changing the till', () => {
  const paid = { ...receipt, previousBalance: 0, total: 200, paid: 250, change: 50, remaining: 0 };
  const result = plan(paid, { ...source, remainingLoan: 0, bills: [paid] }, { ...target, remainingLoan: 0, bills: [] });
  assert.equal(result.targetPatch.remainingLoan, 0);
  assert.equal(result.receiptPatch.total, 200);
  assert.equal(result.targetPatch.bills[0].change, 50);
  for (const field of ['paid', 'cashPaid', 'onlinePaid', 'change', 'items', 'finance']) assert.equal(Object.hasOwn(result.receiptPatch, field), false);
});

test('a payment that also settled previous debt restores that debt on the source', () => {
  const paid = { ...receipt, paid: 250, remaining: 50 };
  const result = plan(paid, { ...source, bills: [paid], remainingLoan: 50 });
  assert.equal(result.sourcePatch.remainingLoan, 100);
  assert.equal(result.targetPatch.remainingLoan, 25);
  assert.equal(result.sourcePatch.remainingLoan + result.targetPatch.remainingLoan, 125);
  assert.throws(() => plan(paid, { ...source, bills: [paid], remainingLoan: 50 }, { ...target, remainingLoan: 0 }), /payment exceeds/);
});

test('walk-in bills can move to saved customers, and repeated transfers preserve the full trail', () => {
  const first = plan(receipt, null);
  assert.equal(first.sourcePatch, null);
  const updated = { ...receipt, ...first.receiptPatch };
  const second = plan(updated, { ...target, ...first.targetPatch }, { ...source, remainingLoan: 100, bills: [], totalBills: 0 }, { ...options, fromCustomerId: 'b' });
  assert.equal(second.receiptPatch.transfers.length, 2);
  assert.equal(second.receiptPatch.customerId, 'a');
  assert.equal(second.sourcePatch.remainingLoan, 75);
  assert.equal(second.targetPatch.remainingLoan, 250);
});

test('store credit is restored to source and deducted atomically from the destination', () => {
  const creditReceipt = { ...receipt, borrowDeduction: 30, remaining: 220 };
  const result = plan(creditReceipt, { ...source, remainingLoan: 220, borrowedBalance: 10 }, { ...target, borrowedBalance: 50 });
  assert.equal(result.sourcePatch.borrowedBalance, 40);
  assert.equal(result.targetPatch.borrowedBalance, 20);
  assert.equal(result.sourcePatch.remainingLoan, 100);
  assert.equal(result.targetPatch.remainingLoan, 195);
  assert.equal(result.sourcePatch.borrowHistory[0].amount, 30);
  assert.equal(result.targetPatch.borrowHistory[0].amount, -30);
  assert.throws(() => plan(creditReceipt), /insufficient store credit/);
  assert.throws(() => plan(creditReceipt, null, { ...target, borrowedBalance: 50 }), /lender credit/);
});

test('invalid and stale transfers stop before any record can be mutated', () => {
  assert.throws(() => plan(receipt, source, target, { ...options, reason: ' ' }), /reason/);
  assert.throws(() => plan(receipt, source, source), /already belongs/);
  assert.throws(() => plan(receipt, source, null), /existing customer/);
  assert.throws(() => plan({ ...receipt, deletedAt: 'today' }), /deleted bill/);
  assert.throws(() => plan(receipt, source, { ...target, deletedAt: 'today' }), /existing customer/);
  assert.throws(() => plan(receipt, source, target, { ...options, fromCustomerId: 'c' }), /changed customers/);
  assert.throws(() => plan({ ...receipt, returnTotal: 10 }), /returns/);
  assert.throws(() => plan({ ...receipt, returnedItems: { rice: 1 } }), /returns/);
  assert.throws(() => plan(receipt, { ...source, remainingLoan: 10 }), /Payments made after/);
  assert.throws(() => plan(receipt, { ...source, bills: [] }), /history is missing/);
  assert.throws(() => plan(receipt, source, { ...target, bills: [receipt] }), /already has/);
});

test('pending goods keep blank distinct from free, and reject malformed quantities and prices', () => {
  assert.deepEqual(normalizeRemainingItems([{ name: '', qty: 1, price: '' }]), []);
  const items = normalizeRemainingItems([{ name: ' Sugar ', qty: '2', price: '', unit: ' kg ' }, { name: 'Free bag', qty: 1, price: '0' }, { name: 'Rice', qty: '.5', price: '250.50' }]);
  assert.deepEqual(items, [{ name: 'Sugar', qty: 2, price: null, unit: 'kg' }, { name: 'Free bag', qty: 1, price: 0, unit: '' }, { name: 'Rice', qty: .5, price: 250.5, unit: '' }]);
  for (const qty of [0, -1, 'abc', Infinity]) assert.throws(() => normalizeRemainingItems([{ name: 'Sugar', qty }]));
  for (const price of [-1, 'abc', Infinity]) assert.throws(() => normalizeRemainingItems([{ name: 'Sugar', qty: 1, price }]));
  assert.throws(() => normalizeRemainingItems([{ name: '', qty: 1, price: 100 }]));
  assert.throws(() => normalizeRemainingItems(Array.from({ length: 51 }, () => ({ name: 'Rice', qty: 1 }))));
});

test('shared receipts show separate pending goods and never expose transfer or correction records', () => {
  const { receiptPatch } = plan();
  const text = receiptText({ receipt: { ...receipt, ...receiptPatch, remainingItems: [{ name: 'Sugar', qty: 2, price: null }, { name: 'Tea', qty: 1, price: 500 }], edits: [{ reason: 'PRIVATE_EDIT' }] }, storeInfo: { name: 'Shop' } });
  assert.match(text, /Remaining items/);
  assert.match(text, /Sugar — 2/);
  assert.doesNotMatch(text, /Sugar.*PKR/);
  assert.match(text, /Tea.*PKR 500/);
  assert.match(text, /Subtotal: PKR 200/);
  assert.match(text, /Grand Total: PKR 275/);
  for (const privateText of ['Wrong customer selected', 'Cashier', 'PRIVATE_EDIT', 'Ali', 'transferred']) assert.equal(text.includes(privateText), false);
});
