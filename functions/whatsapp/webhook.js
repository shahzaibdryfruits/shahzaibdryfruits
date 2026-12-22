import { createHmac, timingSafeEqual } from "node:crypto";
import { publicFailure } from "./receipt.js";

const same = (a, b) => {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
};
const validId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);

export async function handleWebhook({ method, query = {}, headers = {}, rawBody, projectId, phoneNumberId, appSecret, verifyToken, recordStatus, relay }) {
  if (method === "GET") {
    return query["hub.mode"] === "subscribe" && verifyToken && same(query["hub.verify_token"], verifyToken)
      ? { status: 200, body: String(query["hub.challenge"] || "") }
      : { status: 403, body: "Verification failed" };
  }
  if (method !== "POST") return { status: 405, body: "Method not allowed" };
  if (!appSecret || !Buffer.isBuffer(rawBody)) return { status: 403, body: "Invalid signature" };
  const signature = `sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;
  if (!same(headers["x-hub-signature-256"], signature)) return { status: 403, body: "Invalid signature" };
  let body;
  try { body = JSON.parse(rawBody.toString("utf8")); }
  catch { return { status: 400, body: "Invalid JSON" }; }
  if (body.object !== "whatsapp_business_account") return { status: 200, body: "OK" };
  let needsRelay = false;
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value;
      if (change.field !== "messages" || value?.metadata?.phone_number_id !== phoneNumberId) continue;
      for (const status of value.statuses || []) {
        let ref;
        try { ref = JSON.parse(status.biz_opaque_callback_data); } catch { continue; }
        if (!ref || !validId(ref.projectId) || !validId(ref.receiptId) || !validId(ref.requestId)) continue;
        if (ref.projectId !== projectId) { needsRelay = true; continue; }
        if (typeof status.id !== "string" || !["sent", "delivered", "read", "failed"].includes(status.status)) continue;
        const error = status.errors?.[0];
        await recordStatus(ref, {
          status: status.status, messageId: status.id,
          ...(error ? { failure: publicFailure(error), errorCode: String(error.code || "") } : {})
        });
      }
    }
  }
  // Both shops can share the one sender and Meta app. Meta calls one webhook;
  // relay its original signed bytes to the other shop, which independently
  // verifies them and handles only its own project IDs. Never loop relays.
  if (needsRelay && relay && headers["x-whatsapp-relayed"] !== "1") await relay(rawBody, signature);
  return { status: 200, body: "OK" };
}
