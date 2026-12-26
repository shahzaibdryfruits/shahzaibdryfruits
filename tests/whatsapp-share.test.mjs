import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initialShareRecipient, whatsappSharePlan, WHATSAPP_LINK_BUDGET } from '../src/app/utils/whatsappShare.js';
import { loanStatementMessage } from '../src/app/utils/loanStatementText.js';

test('direct chat selects the normalized number and preserves complete Urdu/multiline message text', () => {
  const message = 'منتخب کھاتہ\n2026-01-01 — 2026-01-20\nBill #12 & Payment + PKR 50';
  for (const phone of ['0300 1234567', '+92 300 1234567', '00923001234567']) {
    const plan = whatsappSharePlan(phone, message);
    const url = new URL(plan.url);
    assert.equal(url.origin, 'https://wa.me');
    assert.equal(url.pathname, '/923001234567');
    assert.equal(url.searchParams.get('text'), message);
    assert.equal(plan.needsCopy, false);
  }
  assert.equal(new URL(whatsappSharePlan('+44 7700 900123', message).url).pathname, '/447700900123');
  assert.equal(whatsappSharePlan('invalid', message).canOpen, false);
  assert.equal(whatsappSharePlan('invalid', message).url, '');
});

test('the initial manual-share recipient prefers the primary valid number and supports a valid secondary number', () => {
  assert.equal(initialShareRecipient('03001234567', '+44 7700 900123'), '03001234567');
  assert.equal(initialShareRecipient('', '+44 7700 900123'), '+44 7700 900123');
  assert.equal(initialShareRecipient('invalid', '+44 7700 900123'), '+44 7700 900123');
  assert.equal(initialShareRecipient('', ''), '');
});

test('long statements open the same recipient without truncating or placing an oversized message in the link', () => {
  const message = 'مکمل کھاتہ\n'.repeat(WHATSAPP_LINK_BUDGET);
  const plan = whatsappSharePlan('03001234567', message);
  assert.equal(plan.canOpen, true);
  assert.equal(plan.needsCopy, true);
  assert.equal(plan.url, 'https://wa.me/923001234567');
  assert.equal(message.split('\n').length, WHATSAPP_LINK_BUDGET + 1);
});

test('the chosen-date WhatsApp link contains that period’s transactions and excludes outside records', () => {
  const en = JSON.parse(readFileSync(new URL('../src/locales/en/loans.json', import.meta.url)));
  const customer = { name: 'Test Customer', remainingLoan: 300, bills: [
    { id: 'later', date: '2026-02-01', type: 'Loan Added', amountAdded: 100, notes: 'outside-after' },
    { id: 'inside', date: '2026-01-10', type: 'Loan Added', amountAdded: 100, notes: 'inside-period' },
    { id: 'earlier', date: '2026-01-01', type: 'Loan Added', amountAdded: 100, notes: 'outside-before' }
  ] };
  const message = loanStatementMessage({ customer, storeInfo: { name: 'Test Shop' }, dateRange: { start: '2026-01-10', end: '2026-01-20' }, t: key => en[key] || key });
  const text = new URL(whatsappSharePlan('03001234567', message).url).searchParams.get('text');
  assert.match(text, /inside-period/);
  assert.match(text, /Opening balance: PKR 100/);
  assert.match(text, /Closing balance: PKR 200/);
  assert.match(text, /Current remaining amount: PKR 300/);
  assert.doesNotMatch(text, /outside-after|outside-before/);
});

test('the share UI offers a direct recipient link even while file preparation is pending, and clearly separates file sharing', async t => {
  const { createServer } = await import('vite');
  const { default: react } = await import('@vitejs/plugin-react');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  // Rendering this UI test must neither initialize Firebase nor share/download
  // a real file. File services are not part of the direct-chat path.
  const serviceMock = {
    name: 'share-services-test',
    resolveId(id) { if (id === '../../services/receiptService.js') return '\0share-services-test'; },
    load(id) { if (id === '\0share-services-test') return 'export const buildReceiptFile = () => { throw new Error("no files in render test"); }; export const saveFile = () => {}; export const shareFiles = () => {}; export { whatsappLink, smsLink } from "/src/app/utils/contactLinks.js";'; }
  };
  const server = await createServer({ configFile: false, plugins: [serviceMock, react()], server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  t.after(() => server.close());
  const { ShareSheet } = await server.ssrLoadModule('/src/app/components/common/ShareSheet.jsx');
  const props = { elementId: 'fixture', title: 'Account Statement', phone: '03001234567', message: 'Selected dates\nBill #12', onClose() {}, t: key => key };
  const html = renderToStaticMarkup(createElement(ShareSheet, props));
  assert.match(html, /href="https:\/\/wa.me\/923001234567\?text=Selected%20dates%0ABill%20%2312"/);
  assert.match(html, /WhatsApp to this number/);
  assert.match(html, /Share file — choose contact/);
  assert.match(html, /Details to share/);
  const invalid = renderToStaticMarkup(createElement(ShareSheet, { ...props, phone: '' }));
  assert.doesNotMatch(invalid, /href="https:\/\/wa.me\//);
  assert.match(invalid, /aria-disabled="true"/);
});
