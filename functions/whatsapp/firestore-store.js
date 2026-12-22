import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { newReceiptRequest, nextDeliveryStatus } from "./receipt.js";
const stamp = () => ({ updatedAt: FieldValue.serverTimestamp() });
const finalStates = new Set(["accepted", "sent", "delivered", "read", "failed", "uncertain", "superseded", "not_configured", "expired"]);

export function firestoreStore(db, receiptId, requestId, now = Date.now) {
  const ref = db.doc(`whatsappDeliveries/${receiptId}/requests/${requestId}`);
  const receiptRef = db.doc(`receipts/${receiptId}`);
  async function isCurrent(transaction, request) {
    const snapshot = await transaction.get(receiptRef);
    const receipt = snapshot.data();
    if (!newReceiptRequest(null, receipt) || receipt.whatsappRequest.id !== request.id) return false;
    if (receipt.customerId && /^[A-Za-z0-9_-]+$/.test(receipt.customerId)) {
      const customer = await transaction.get(db.doc(`customers/${receipt.customerId}`));
      const data = customer.data();
      if (data?.deletedAt || (data && Object.hasOwn(data, "whatsappReceiptPhone") && data.whatsappReceiptPhone !== request.recipient)) return false;
    }
    return true;
  }
  return {
    claim: request => db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      const job = snapshot.data();
      if (finalStates.has(job?.status)) return false;
      if (job?.status === "submitting") {
        if (job.updatedAt?.toMillis() > now() - 180000) throw new Error("Submission in progress");
        tx.set(ref, { status: "uncertain", failure: "submission_unknown", ...stamp() }, { merge: true });
        return false;
      }
      if (job?.status === "processing" && job.updatedAt?.toMillis() > now() - 180000) throw new Error("Receipt worker in progress");
      if ((job?.attempts || 0) >= 5) {
        tx.set(ref, { status: "failed", failure: "retry_limit", ...stamp() }, { merge: true });
        return false;
      }
      tx.set(ref, {
        status: "processing", requestId, recipient: request.recipient, action: request.action,
        attempts: (job?.attempts || 0) + 1,
        createdAt: job?.createdAt || FieldValue.serverTimestamp(),
        // Firestore TTL can remove delivery logs after the receipt archive window.
        expiresAt: Timestamp.fromMillis(now() + 90 * 86400000), ...stamp()
      }, { merge: true });
      return true;
    }),
    patch: fields => db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      // Preserve a delivery webhook that arrived while the API call timed out.
      if (["accepted", "sent", "delivered", "read", "failed"].includes(snapshot.data()?.status)) return;
      tx.set(ref, { ...fields, ...stamp() }, { merge: true });
    }),
    settings: async () => (await db.doc("settings/store").get()).data() || {},
    isCurrent: request => db.runTransaction(tx => isCurrent(tx, request)),
    beginSubmission: request => db.runTransaction(async tx => {
      if (!await isCurrent(tx, request)) return false;
      tx.set(ref, { status: "submitting", ...stamp() }, { merge: true });
      return true;
    }),
    accept: messageId => db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      const job = snapshot.data();
      // A signed delivery webhook can arrive before the send call returns.
      const status = nextDeliveryStatus(job?.status, "accepted") || job?.status || "accepted";
      tx.set(ref, { status, messageId, acceptedAt: FieldValue.serverTimestamp(), ...stamp() }, { merge: true });
    })
  };
}

