import test from "node:test";
import assert from "node:assert/strict";
import { makeWhatsAppRequest, receiptRecipient, whatsappQueueEntry } from "../src/app/utils/whatsappReceipt.js";

test("automatic receipts require permission for the exact normalized recipient", () => {
  const receipt = { customerPhone: "03001234567", customerPhone2: "03007654321" };
  assert.equal(receiptRecipient(receipt), "923001234567");
  assert.equal(makeWhatsAppRequest(receipt, "", "created", "r1"), null);
  assert.equal(makeWhatsAppRequest(receipt, "923007654321", "created", "r1"), null);
  assert.equal(makeWhatsAppRequest({ ...receipt, customerPhone: "03001111111" }, "923001234567", "created", "r1"), null);
  assert.deepEqual(makeWhatsAppRequest(receipt, "923001234567", "created", "r1"), {
    id: "r1", action: "created", recipient: "923001234567", consentPhone: "923001234567", provider: "qr"
  });
});

test("only QR requests enqueue a durable outbox entry with no message or phone payload", () => {
  const request = makeWhatsAppRequest({ customerPhone: "03001234567" }, "923001234567", "created", "req1");
  const timestamp = { serverTimestamp: true };
  assert.deepEqual(whatsappQueueEntry("bill1", request, timestamp), {
    id: "bill1_req1", data: { receiptId: "bill1", requestId: "req1", state: "pending", createdAt: timestamp }
  });
  assert.equal(whatsappQueueEntry("bill1", null, timestamp), null);
  assert.equal(whatsappQueueEntry("bill1", { ...request, provider: "cloud" }, timestamp), null);
});

test("a secondary number is used only when the primary is empty, never as an automatic fallback", () => {
  assert.equal(receiptRecipient({ customerPhone: "", customerPhone2: "03007654321" }), "923007654321");
  assert.equal(receiptRecipient({ customerPhone: "bad", customerPhone2: "03007654321" }), "");
  assert.equal(makeWhatsAppRequest({}, "", "created", "r1"), null);
});

test("each correction can request the updated receipt without reusing the creation request", () => {
  const receipt = { customerPhone: "03001234567" };
  const first = makeWhatsAppRequest(receipt, "923001234567", "created", "new");
  const edit = makeWhatsAppRequest(receipt, "923001234567", "updated", "edit");
  assert.notEqual(first.id, edit.id);
  assert.equal(edit.action, "updated");
});
