import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { newReceiptRequest, templatePayload, loadConfig, matchesSender, nextDeliveryStatus, publicFailure } from "../receipt.js";
import { deliverReceipt } from "../worker.js";
import { createMetaClient, MetaError } from "../meta.js";
import { handleWebhook } from "../webhook.js";
import { receiptPdf } from "../pdf.js";

const config = { phoneNumberId: "12345", version: "v23.0", template: "shop_receipt", language: "en" };
const receipt = {
  id: "bill1", billNumber: 123, date: "2026-10-29", customerName: "Ali", customerPhone: "03001234567",
  whatsappConsentPhone: "923001234567", whatsappRequest: { id: "req1", action: "created", recipient: "923001234567", consentPhone: "923001234567" },
  items: [{ name: "Rice", qty: 0.25, measureLabel: "250 g", price: 400, unitCost: 300 }],
  subtotal: 100, expenses: [{ label: "Delivery", amount: 20 }], previousBalance: 50, total: 170, paid: 100, remaining: 70,
  finance: { grossProfit: 25 }
};

function harness(overrides = {}) {
  const jobs = new Map();
  const calls = [];
  let current;
  const store = {
    async claim(request) {
      current = jobs.get(request.id);
      if (current && !["retrying"].includes(current.status)) return false;
      current = { status: "processing", attempts: (current?.attempts || 0) + 1 };
      jobs.set(request.id, current);
      return true;
    },
    async patch(patch) { Object.assign(current, patch); },
    async settings() { return { storeInfo: { name: "Test Shop" } }; },
    async isCurrent() { return true; },
    async beginSubmission() { current.status = "submitting"; return true; },
    async accept(messageId) { Object.assign(current, { status: "accepted", messageId }); }
  };
  const meta = {
    async verifySender() { calls.push("verify"); },
    async upload(pdf, filename) { calls.push({ pdf, filename }); return "media1"; },
    async send(payload) { calls.push(payload); return "wamid.1"; }
  };
  const args = {
    receipt: structuredClone(receipt), before: null, receiptId: receipt.id, projectId: "shop-one", config, token: "server-secret",
    store, meta, renderPdf: async () => Buffer.from("%PDF-1.3\nreceipt"), ...overrides
  };
  return { args, calls, jobs, store, meta, run: () => deliverReceipt(args) };
}

test("only a new, consented creation or edit marker triggers sending", () => {
  assert.equal(newReceiptRequest(null, receipt).id, "req1");
  assert.equal(newReceiptRequest(receipt, { ...receipt, receiptGenerated: true }), null);
  assert.equal(newReceiptRequest(receipt, { ...receipt, returnTotal: 10 }), null);
  assert.equal(newReceiptRequest(null, { ...receipt, deletedAt: "2026-10-29" }), null);
  assert.equal(newReceiptRequest(null, { ...receipt, whatsappConsentPhone: "" }), null);
  assert.equal(newReceiptRequest(null, { ...receipt, customerPhone: "03000000000" }), null);
  assert.equal(newReceiptRequest(null, { ...receipt, whatsappRequest: null }), null);
  assert.equal(newReceiptRequest(null, { ...receipt, whatsappRequest: { ...receipt.whatsappRequest, id: "bad/path" } }), null);
  const edited = { ...receipt, whatsappRequest: { ...receipt.whatsappRequest, id: "req2", action: "updated" } };
  assert.equal(newReceiptRequest(receipt, edited).action, "updated");
});

test("configuration is disabled until explicitly enabled with a valid API version and template", () => {
  const env = { WHATSAPP_ENABLED: "true", WHATSAPP_PHONE_NUMBER_ID: "12345", WHATSAPP_GRAPH_VERSION: "v23.0", WHATSAPP_TEMPLATE_NAME: "shop_receipt", WHATSAPP_TEMPLATE_LANGUAGE: "en" };
  assert.deepEqual(loadConfig(env), config);
  assert.equal(loadConfig({ ...env, WHATSAPP_ENABLED: "false" }), null);
  assert.equal(loadConfig({ ...env, WHATSAPP_GRAPH_VERSION: "" }), null);
  assert.equal(loadConfig({ ...env, WHATSAPP_PHONE_NUMBER_ID: "https://other.host" }), null);
  assert.ok(matchesSender("+92 301 9866811"));
  assert.ok(!matchesSender("+92 300 1234567"));
});

test("a saved receipt uploads its PDF and uses an approved document template, without exposing costs", async () => {
  const h = harness();
  await h.run();
  assert.equal(h.jobs.get("req1").status, "accepted");
  assert.equal(h.jobs.get("req1").messageId, "wamid.1");
  const payload = h.calls.at(-1);
  assert.equal(payload.to, "923001234567");
  assert.equal(payload.type, "template");
  assert.equal(payload.template.components[0].parameters[0].document.id, "media1");
  assert.deepEqual(payload.template.components[1].parameters.map(p => p.text), ["Test Shop", "123", "new"]);
  assert.deepEqual(JSON.parse(payload.biz_opaque_callback_data), { projectId: "shop-one", receiptId: "bill1", requestId: "req1" });
  const json = JSON.stringify(payload);
  assert.ok(!json.includes("unitCost"));
  assert.ok(!json.includes("grossProfit"));
  assert.ok(!json.includes("server-secret"));
});

test("replayed creation events send once; a correction sends a separate updated PDF", async () => {
  const h = harness();
  await h.run();
  await h.run();
  assert.equal(h.calls.filter(c => c.type === "template").length, 1);
  h.args.before = receipt;
  h.args.receipt.whatsappRequest = { ...receipt.whatsappRequest, id: "req2", action: "updated" };
  h.args.receipt.total = 270;
  await h.run();
  assert.equal(h.calls.filter(c => c.type === "template").length, 2);
  assert.equal(h.calls.at(-1).template.components[0].parameters[0].document.filename, "bill-123-updated.pdf");
  assert.equal(h.calls.at(-1).template.components[1].parameters[2].text, "updated");
});

test("missing setup makes no provider calls and does not pretend a message was sent", async () => {
  const h = harness({ config: null });
  await h.run();
  assert.equal(h.jobs.get("req1").status, "not_configured");
  assert.equal(h.calls.length, 0);
});

test("deleted, superseded and revoked receipts stop before sending, including during PDF upload", async () => {
  const h = harness();
  h.store.isCurrent = async () => false;
  await h.run();
  assert.equal(h.jobs.get("req1").status, "superseded");
  assert.equal(h.calls.length, 0);
  const later = harness();
  later.store.beginSubmission = async () => false;
  await later.run();
  assert.equal(later.jobs.get("req1").status, "superseded");
  assert.equal(later.calls.filter(c => c.type === "template").length, 0);
});

test("a connection failure before submission can retry, but an ambiguous send never auto-resends", async () => {
  const h = harness();
  h.meta.upload = async () => { throw new Error("Network unavailable"); };
  await assert.rejects(h.run());
  assert.equal(h.jobs.get("req1").status, "retrying");
  h.meta.upload = async () => "media1";
  await h.run();
  assert.equal(h.jobs.get("req1").status, "accepted");
  const uncertain = harness();
  uncertain.meta.send = async () => { uncertain.calls.push("submission"); throw new Error("Connection closed after sending"); };
  await uncertain.run();
  assert.equal(uncertain.jobs.get("req1").status, "uncertain");
  await uncertain.run();
  assert.equal(uncertain.calls.filter(c => c === "submission").length, 1);
});

test("definite provider rejection is failed, rate limiting retries, and undeliverable never means definitely not on WhatsApp", async () => {
  const h = harness();
  h.meta.send = async () => { throw new MetaError(131026, 400); };
  await h.run();
  assert.equal(h.jobs.get("req1").status, "failed");
  assert.equal(h.jobs.get("req1").failure, "undeliverable");
  const limited = harness();
  limited.meta.send = async () => { throw new MetaError(130429, 429); };
  await assert.rejects(limited.run());
  assert.equal(limited.jobs.get("req1").status, "retrying");
  assert.equal(publicFailure({ code: "wrong_sender" }), "configuration");
});

test("Meta client verifies the sender and uploads private binary media using only server credentials", async () => {
  const calls = [];
  const meta = createMetaClient(config, "private-token", async (url, options) => {
    calls.push({ url, options });
    const data = url.includes("fields=") ? { display_phone_number: "+92 301 9866811" } : url.endsWith("/media") ? { id: "m1" } : { messages: [{ id: "msg1" }] };
    return { ok: true, json: async () => data };
  });
  await meta.verifySender();
  assert.equal(await meta.upload(Buffer.from("pdf"), "receipt.pdf"), "m1");
  assert.equal(await meta.send({ type: "template" }), "msg1");
  assert.ok(calls.every(c => c.url.startsWith("https://graph.facebook.com/v23.0/12345")));
  assert.ok(calls.every(c => c.options.headers.Authorization === "Bearer private-token"));
  assert.equal(calls[1].options.body.get("file").type, "application/pdf");
  const wrongSender = createMetaClient(config, "private-token", async () => ({ ok: true, json: async () => ({ display_phone_number: "03001234567" }) }));
  await assert.rejects(wrongSender.verifySender(), error => error.code === "wrong_sender");
});

function webhookArgs(project = "shop-one") {
  const updates = [];
  const relays = [];
  const body = { object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
    metadata: { phone_number_id: "12345" }, statuses: [{ id: "wamid.1", status: "delivered", biz_opaque_callback_data: JSON.stringify({ projectId: project, receiptId: "bill1", requestId: "req1" }) }]
  } }] }] };
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = `sha256=${createHmac("sha256", "app-secret").update(rawBody).digest("hex")}`;
  const args = {
    method: "POST", rawBody, headers: { "x-hub-signature-256": signature }, projectId: "shop-one", phoneNumberId: "12345",
    appSecret: "app-secret", verifyToken: "verify-secret", recordStatus: async (...data) => updates.push(data), relay: async (...data) => relays.push(data)
  };
  return { args, updates, relays };
}

test("webhooks verify Meta signatures and record delivery only for this sender and project", async () => {
  const h = webhookArgs();
  assert.equal((await handleWebhook(h.args)).status, 200);
  assert.equal(h.updates[0][1].status, "delivered");
  assert.equal((await handleWebhook({ ...h.args, rawBody: Buffer.from("tampered") })).status, 403);
  assert.equal((await handleWebhook({ ...h.args, headers: {} })).status, 403);
  assert.equal(h.updates.length, 1);
  assert.equal((await handleWebhook({ ...h.args, phoneNumberId: "other" })).status, 200);
  assert.equal(h.updates.length, 1);
});

test("both shops sharing a sender route signed delivery events to the matching project without loops", async () => {
  const h = webhookArgs("shop-two");
  assert.equal((await handleWebhook(h.args)).status, 200);
  assert.equal(h.updates.length, 0);
  assert.equal(h.relays.length, 1);
  assert.equal(h.relays[0][0], h.args.rawBody);
  await handleWebhook({ ...h.args, headers: { ...h.args.headers, "x-whatsapp-relayed": "1" } });
  assert.equal(h.relays.length, 1);
  await handleWebhook({ ...h.args, projectId: "shop-two" });
  assert.equal(h.updates.length, 1);
});

test("webhook challenge needs the verify token and out-of-order notifications never downgrade delivery", async () => {
  const h = webhookArgs();
  const query = { "hub.mode": "subscribe", "hub.verify_token": "verify-secret", "hub.challenge": "12345" };
  assert.deepEqual(await handleWebhook({ ...h.args, method: "GET", query }), { status: 200, body: "12345" });
  assert.equal((await handleWebhook({ ...h.args, method: "GET", query: { ...query, "hub.verify_token": "wrong" } })).status, 403);
  assert.equal(nextDeliveryStatus("read", "sent"), null);
  assert.equal(nextDeliveryStatus("delivered", "failed"), null);
  assert.equal(nextDeliveryStatus("submitting", "delivered"), "delivered");
  assert.equal(nextDeliveryStatus("failed", "read"), "read");
});

test("template values are single-line and the PDF supports Urdu names, fractional stock and multiple pages", () => {
  const payload = templatePayload(config, receipt, receipt.whatsappRequest, "m1", "Shop\nName\tHere", "callback");
  assert.equal(payload.template.components[1].parameters[0].text, "Shop Name Here");
  const pdf = receiptPdf({ ...receipt, customerName: "محمد علی", items: Array.from({ length: 70 }, (_, i) => ({ name: `${i + 1} چاول`, qty: 0.25, measureLabel: "250 g", price: 400 })) }, { storeInfo: { name: "Test Shop" } }, "updated");
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  const structure = pdf.toString("latin1");
  assert.match(structure, /\/Type \/Pages/);
  assert.ok((structure.match(/\/Type \/Page\b/g) || []).length > 1);
  assert.ok(!structure.includes("unitCost"));
  assert.ok(!structure.includes("grossProfit"));
});

test("the deployable codebase exports only the receipt worker and signed webhook", async () => {
  process.env.GCLOUD_PROJECT ||= "demo-whatsapp-tests";
  const exports = await import("../index.js");
  assert.deepEqual(Object.keys(exports).sort(), ["sendWhatsAppReceipt", "whatsappWebhook"]);
  assert.equal(exports.sendWhatsAppReceipt.__endpoint.platform, "gcfv2");
  // A QR bill must return before any secret lookup or database/provider call.
  await exports.sendWhatsAppReceipt.run({ data: { before: { data: () => null }, after: { data: () => ({ ...receipt, whatsappRequest: { ...receipt.whatsappRequest, provider: "qr" } }) } }, params: { receiptId: "bill1" } });
});
