import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { createHash } from "node:crypto";
import { firestoreStore } from "../functions/whatsapp/firestore-store.js";
import { nextDeliveryStatus } from "../functions/whatsapp/receipt.js";
import { ackStatus } from "./delivery.js";

const messageKey = id => createHash("sha256").update(id).digest("hex");
const stamp = () => ({ updatedAt: FieldValue.serverTimestamp() });

export function firebaseProjects(config) {
  return config.projects.map(projectId => {
    const app = initializeApp({ projectId, credential: config.credentials[projectId] ? cert(config.credentials[projectId]) : applicationDefault() }, `whatsapp-${projectId}`);
    return { projectId, app, db: getFirestore(app), auth: getAuth(app) };
  });
}

export function taskStore(project, task, onAccepted = async () => {}) {
  const { db } = project;
  const base = firestoreStore(db, task.receiptId, task.requestId);
  const queue = db.doc(`whatsappQueue/${task.id}`);
  const delivery = db.doc(`whatsappDeliveries/${task.receiptId}/requests/${task.requestId}`);
  return {
    ...base,
    receipt: async () => {
      const snapshot = await db.doc(`receipts/${task.receiptId}`).get();
      return snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null;
    },
    status: async () => (await delivery.get()).data(),
    processing: () => queue.update({ state: "processing", availableAt: Timestamp.fromMillis(Date.now() + 180000), ...stamp() }),
    submitting: () => queue.update({ state: "submitting", availableAt: Timestamp.fromMillis(Date.now() + 180000), ...stamp() }),
    defer: delay => queue.update({ state: "retrying", availableAt: Timestamp.fromMillis(Date.now() + delay), ...stamp() }),
    finish: state => queue.update({ state, availableAt: FieldValue.delete(), completedAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 90 * 86400000), ...stamp() }),
    accept: async messageId => {
      await db.runTransaction(async tx => {
        const old = (await tx.get(delivery)).data();
        const status = nextDeliveryStatus(old?.status, "accepted") || old?.status || "accepted";
        tx.set(delivery, { messageId, status, acceptedAt: FieldValue.serverTimestamp(), ...stamp() }, { merge: true });
        tx.set(db.doc(`whatsappMessageIndex/${messageKey(messageId)}`), { receiptId: task.receiptId, requestId: task.requestId, messageId, expiresAt: Timestamp.fromMillis(Date.now() + 90 * 86400000) });
        tx.update(queue, { state: "accepted", availableAt: FieldValue.delete(), completedAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 90 * 86400000), ...stamp() });
      });
      await onAccepted(messageId);
    }
  };
}

export async function recordAck(projects, messageId, ack) {
  const status = ackStatus(ack);
  if (!status || typeof messageId !== "string" || messageId.length > 500) return false;
  for (const { db } of projects) {
    const index = (await db.doc(`whatsappMessageIndex/${messageKey(messageId)}`).get()).data();
    if (!index || index.messageId !== messageId) continue;
    await db.runTransaction(async tx => {
      const ref = db.doc(`whatsappDeliveries/${index.receiptId}/requests/${index.requestId}`);
      const old = (await tx.get(ref)).data();
      if (!old || old.messageId !== messageId) return;
      const next = nextDeliveryStatus(old.status, status);
      if (next) tx.set(ref, { status: next, ...(next === "failed" ? { failure: "whatsapp_rejected" } : {}), ...stamp() }, { merge: true });
    });
    return true;
  }
  return false;
}
