import { initializeApp, getApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret, defineString } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { createMetaClient } from "./meta.js";
import { deliverReceipt } from "./worker.js";
import { receiptPdf } from "./pdf.js";
import { loadConfig, newReceiptRequest, nextDeliveryStatus } from "./receipt.js";
import { handleWebhook } from "./webhook.js";
import { firestoreStore } from "./firestore-store.js";

initializeApp();
const db = getFirestore();
const accessToken = defineSecret("WHATSAPP_ACCESS_TOKEN");
const appSecret = defineSecret("WHATSAPP_APP_SECRET");
const verifyToken = defineSecret("WHATSAPP_WEBHOOK_VERIFY_TOKEN");
const region = defineString("WHATSAPP_REGION", { default: "asia-south1" });
const projectId = () => getApp().options.projectId || process.env.GCLOUD_PROJECT;
const stamp = () => ({ updatedAt: FieldValue.serverTimestamp() });
const jobRef = (receiptId, requestId) => db.doc(`whatsappDeliveries/${receiptId}/requests/${requestId}`);

export const sendWhatsAppReceipt = onDocumentWritten({
  document: "receipts/{receiptId}", region, secrets: [accessToken],
  retry: true, timeoutSeconds: 180, memory: "512MiB", maxInstances: 4
}, async event => {
  const before = event.data?.before.data();
  const receipt = event.data?.after.data();
  const request = newReceiptRequest(before, receipt);
  if (!request || request.provider === "qr") return;
  const config = loadConfig(process.env);
  const token = accessToken.value();
  try {
    await deliverReceipt({
      before, receipt, receiptId: event.params.receiptId, projectId: projectId(), config, token,
      store: firestoreStore(db, event.params.receiptId, request.id),
      meta: config && token ? createMetaClient(config, token) : null, renderPdf: receiptPdf
    });
  } catch {
    // Don't log provider bodies, access tokens, receipt contents or phone numbers.
    logger.warn("WhatsApp receipt will retry before submission.", { receiptId: event.params.receiptId, requestId: request.id });
    throw new Error("WhatsApp receipt processing temporarily unavailable");
  }
});

export const whatsappWebhook = onRequest({
  region, secrets: [appSecret, verifyToken], timeoutSeconds: 60, maxInstances: 4,
  cors: false, invoker: "public"
}, async (req, res) => {
  try {
    const peer = process.env.WHATSAPP_PEER_WEBHOOK_URL;
    const result = await handleWebhook({
      method: req.method, query: req.query, headers: req.headers, rawBody: req.rawBody,
      projectId: projectId(), phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
      appSecret: appSecret.value(), verifyToken: verifyToken.value(),
      recordStatus: (ref, fields) => db.runTransaction(async tx => {
        const delivery = jobRef(ref.receiptId, ref.requestId);
        const snapshot = await tx.get(delivery);
        const job = snapshot.data();
        if (!job || (job.messageId && job.messageId !== fields.messageId)) return;
        const status = nextDeliveryStatus(job.status, fields.status);
        if (status) tx.set(delivery, { ...fields, status, ...stamp() }, { merge: true });
      }),
      relay: peer ? async (rawBody, signature) => {
        const url = new URL(peer);
        if (url.protocol !== "https:" || !(url.hostname.endsWith(".cloudfunctions.net") || url.hostname.endsWith(".run.app"))) throw new Error("Invalid peer webhook URL");
        const response = await fetch(url, {
          method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature, "X-WhatsApp-Relayed": "1" },
          body: rawBody, signal: AbortSignal.timeout(15000), redirect: "error"
        });
        if (!response.ok) throw new Error("Peer webhook unavailable");
      } : null
    });
    res.status(result.status).type("text/plain").send(result.body);
  } catch {
    logger.warn("WhatsApp webhook processing temporarily unavailable");
    res.status(503).send("Please retry");
  }
});
