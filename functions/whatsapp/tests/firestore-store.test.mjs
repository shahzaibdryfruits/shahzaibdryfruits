import test from "node:test";
import assert from "node:assert/strict";
import { firestoreStore } from "../firestore-store.js";
import { deliverReceipt } from "../worker.js";
import { Timestamp } from "firebase-admin/firestore";

// Exercise the actual adapter with serialized atomic transactions. This fake
// does no IAM/network work; live Firestore rules/deployment remain a separate
// staging check described in the setup guide.
function database(now = 1000000) {
  const docs = new Map();
  let tail = Promise.resolve();
  function save(path, data, merge = false) {
    const fields = Object.fromEntries(Object.entries(data).map(([key, value]) =>
      [key, value?.constructor?.name === "ServerTimestampTransform" ? Timestamp.fromMillis(now) : value]));
    docs.set(path, merge ? { ...docs.get(path), ...fields } : fields);
  }
  const db = {
    doc(path) { return { path, async get() { return { data: () => docs.get(path) }; } }; },
    runTransaction(fn) {
      const result = tail.then(async () => {
        const writes = [];
        const result = await fn({
          async get(ref) { return { data: () => docs.get(ref.path), exists: docs.has(ref.path) }; },
          set(ref, data, options) { writes.push([ref.path, data, options?.merge]); }
        });
        for (const args of writes) save(...args);
        return result;
      });
      tail = result.catch(() => {});
      return result;
    }
  };
  return { db, docs, save, clock: () => now };
}
const request = { id: "req1", action: "created", recipient: "923001234567", consentPhone: "923001234567" };
const receipt = { id: "bill1", customerId: "CUST-1", customerPhone: "03001234567", whatsappRequest: request, whatsappConsentPhone: request.recipient, items: [{ name: "Rice", qty: 1, price: 100 }] };
const path = "whatsappDeliveries/bill1/requests/req1";
function setup() {
  const h = database();
  h.save("receipts/bill1", receipt);
  h.save("customers/CUST-1", { whatsappReceiptPhone: request.recipient });
  return { ...h, store: firestoreStore(h.db, "bill1", "req1", h.clock) };
}

test("concurrent trigger invocations claim one persistent job and accepted events never resubmit", async () => {
  const h = setup();
  const results = await Promise.allSettled([h.store.claim(request), h.store.claim(request)]);
  assert.equal(results.filter(r => r.status === "fulfilled" && r.value === true).length, 1);
  assert.equal(results.filter(r => r.status === "rejected").length, 1);
  await h.store.accept("wamid.1");
  assert.equal(await h.store.claim(request), false);
  assert.equal(h.docs.get(path).status, "accepted");
});

test("stale processing is recoverable, while stale submission is uncertain and must not resend", async () => {
  const h = setup();
  h.save(path, { status: "processing", attempts: 1, updatedAt: Timestamp.fromMillis(1) });
  assert.equal(await h.store.claim(request), true);
  assert.equal(h.docs.get(path).attempts, 2);
  h.save(path, { status: "submitting", attempts: 1, updatedAt: Timestamp.fromMillis(1) });
  assert.equal(await h.store.claim(request), false);
  assert.equal(h.docs.get(path).status, "uncertain");
});

test("persistent attempts stop after five safe retries", async () => {
  const h = setup();
  h.save(path, { status: "retrying", attempts: 5 });
  assert.equal(await h.store.claim(request), false);
  assert.equal(h.docs.get(path).status, "failed");
  assert.equal(h.docs.get(path).failure, "retry_limit");
});

test("a newer revision, deleted receipt, return, or withdrawn customer permission blocks submission", async () => {
  for (const changed of [
    { ...receipt, whatsappRequest: { ...request, id: "req2" } },
    { ...receipt, deletedAt: "2026-10-29" },
    { ...receipt, returnTotal: 1 }
  ]) {
    const h = setup();
    h.save("receipts/bill1", changed);
    assert.equal(await h.store.beginSubmission(request), false);
  }
  const h = setup();
  h.save("customers/CUST-1", { whatsappReceiptPhone: "" });
  assert.equal(await h.store.beginSubmission(request), false);
});

test("a webhook arriving before the API response or timeout keeps its confirmed delivery state", async () => {
  const h = setup();
  await h.store.claim(request);
  h.save(path, { status: "delivered", messageId: "wamid.1" }, true);
  await h.store.accept("wamid.1");
  await h.store.patch({ status: "uncertain", failure: "submission_unknown" });
  assert.equal(h.docs.get(path).status, "delivered");
});

test("the real persistent adapter sends once across duplicate events and never regresses confirmed delivery", async () => {
  const h = setup();
  let sends = 0;
  const args = { before: null, receipt, receiptId: "bill1", projectId: "shop-one", token: "test-token", config: { template: "shop_receipt", language: "en" }, store: h.store,
    renderPdf: () => Buffer.from("PDF"), meta: {
      async verifySender() {}, async upload() { return "media1"; },
      async send() { sends++; h.save(path, { status: "delivered", messageId: "wamid.1" }, true); return "wamid.1"; }
    }
  };
  await deliverReceipt(args);
  await deliverReceipt(args);
  assert.equal(sends, 1);
  assert.equal(h.docs.get(path).status, "delivered");
});
