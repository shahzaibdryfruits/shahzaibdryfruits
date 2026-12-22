import test from "node:test";
import assert from "node:assert/strict";
import { deliverQueuedReceipt, ackStatus, newerAck } from "../delivery.js";

const request = { id: "req1", provider: "qr", action: "created", recipient: "923001234567", consentPhone: "923001234567" };
const receipt = { id: "bill1", billNumber: 123, customerPhone: "03001234567", whatsappConsentPhone: request.recipient, whatsappRequest: request, items: [{ name: "Rice", qty: 2, price: 100 }] };
function setup() {
  const job = {};
  const calls = [];
  let queueState;
  const store = {
    receipt: async () => structuredClone(receipt),
    claim: async () => { if (job.status && job.status !== "retrying") return false; job.status = "processing"; job.attempts = (job.attempts || 0) + 1; return true; },
    status: async () => job,
    processing: async () => { queueState = "processing"; },
    submitting: async () => { queueState = "submitting"; },
    defer: async delay => { queueState = "retrying"; calls.push({ delay }); },
    finish: async state => { queueState = state; },
    patch: async patch => Object.assign(job, patch),
    isCurrent: async () => true,
    beginSubmission: async () => { job.status = "submitting"; return true; },
    settings: async () => ({ storeInfo: { name: "Test Shop" } }),
    accept: async id => { Object.assign(job, { status: "accepted", messageId: id }); queueState = "accepted"; }
  };
  const connection = { state: "ready", recipient: async number => `${number}@c.us`, send: async (...args) => { calls.push({ send: args }); return "msg1"; } };
  const args = { task: { receiptId: "bill1", requestId: "req1", createdAt: 1000 }, store, connection, now: () => 2000, renderPdf: async value => { calls.push({ rendered: value }); return Buffer.from("PDF"); }, makeMedia: (buffer, filename) => ({ buffer, filename }) };
  return { job, calls, store, connection, args, queueState: () => queueState, run: () => deliverQueuedReceipt(args) };
}

test("a QR receipt sends its PDF to the checked WhatsApp account exactly once", async () => {
  const h = setup(); await h.run(); await h.run();
  const sends = h.calls.filter(c => c.send);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].send[0], "923001234567@c.us");
  assert.equal(sends[0].send[1].filename, "bill-123.pdf");
  assert.equal(sends[0].send[2], "Test Shop | Bill #123");
  assert.equal(h.job.status, "accepted");
});

test("corrections produce a new updated PDF with the corrected data", async () => {
  const h = setup();
  const edited = { ...receipt, total: 500, whatsappRequest: { ...request, id: "req2", action: "updated" } };
  h.args.task.requestId = "req2"; h.store.receipt = async () => edited;
  await h.run();
  assert.equal(h.calls.find(c => c.rendered).rendered.total, 500);
  assert.equal(h.calls.find(c => c.send).send[1].filename, "bill-123-updated.pdf");
  assert.match(h.calls.find(c => c.send).send[2], /Updated receipt/);
});

test("disconnected sessions wait without consuming delivery attempts or discarding the receipt", async () => {
  const h = setup(); h.connection.state = "disconnected"; await h.run();
  assert.equal(h.queueState(), "retrying");
  assert.equal(h.job.attempts, undefined);
  assert.equal(h.calls.filter(c => c.send).length, 0);
});

test("a recipient absent from WhatsApp is marked failed and no second number is tried", async () => {
  const h = setup(); h.connection.recipient = async () => null; await h.run();
  assert.equal(h.job.failure, "not_on_whatsapp");
  assert.equal(h.job.status, "failed");
  assert.equal(h.calls.filter(c => c.send).length, 0);
});

test("a dropped connection before submission retries; ambiguous results after sending never auto-resend", async () => {
  const h = setup(); h.connection.recipient = async () => { throw new Error("Offline"); }; await h.run();
  assert.equal(h.job.status, "retrying");
  const ambiguous = setup(); ambiguous.connection.send = async () => { ambiguous.calls.push({ send: true }); throw new Error("Response lost"); };
  await ambiguous.run(); await ambiguous.run();
  assert.equal(ambiguous.job.status, "uncertain");
  assert.equal(ambiguous.calls.filter(c => c.send).length, 1);
});

test("old revisions, missing permission, Cloud API requests, returns and deleted bills do not send", async () => {
  for (const changed of [
    { ...receipt, whatsappRequest: { ...request, id: "newer" } },
    { ...receipt, whatsappConsentPhone: "" },
    { ...receipt, whatsappRequest: { ...request, provider: "cloud" } },
    { ...receipt, returnTotal: 1 }, { ...receipt, deletedAt: "2026-10-29" }, null
  ]) {
    const h = setup(); h.store.receipt = async () => changed; await h.run();
    assert.equal(h.queueState(), "superseded");
    assert.equal(h.calls.filter(c => c.send).length, 0);
  }
});

test("withdrawn consent during preparation cancels the send and old queued bills expire", async () => {
  const h = setup(); h.store.beginSubmission = async () => false; await h.run();
  assert.equal(h.job.status, "superseded");
  const expired = setup(); expired.args.now = () => 90000000; await expired.run();
  assert.equal(expired.job.status, "expired");
  assert.equal(expired.calls.filter(c => c.send).length, 0);
});

test("server and customer acknowledgement states are distinguished", () => {
  assert.equal(ackStatus(0), "accepted"); assert.equal(ackStatus(1), "sent");
  assert.equal(ackStatus(2), "delivered"); assert.equal(ackStatus(3), "read");
  assert.equal(ackStatus(-1), "failed"); assert.equal(ackStatus(99), null);
  assert.equal(newerAck(2, 1), 2);
  assert.equal(newerAck(2, -1), 2);
  assert.equal(newerAck(1, -1), -1);
  assert.equal(newerAck(undefined, 3), 3);
});

test("the actual shop sender is recorded and changing accounts during preparation defers without sending", async () => {
  const first = setup(); first.connection.sender = "923001111111";
  await first.run(); assert.equal(first.job.sender, "923001111111");
  const second = setup(); second.connection.sender = "923002222222"; second.connection.sessionVersion = 1;
  second.args.renderPdf = async () => { second.connection.sessionVersion++; return Buffer.from("PDF"); };
  await second.run();
  assert.equal(second.job.status, "retrying");
  assert.equal(second.calls.filter(c => c.send).length, 0);
});
