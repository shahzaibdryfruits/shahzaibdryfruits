import { newReceiptRequest, receiptFilename, nextDeliveryStatus } from "../functions/whatsapp/receipt.js";

export async function deliverQueuedReceipt({ task, store, connection, renderPdf, makeMedia, now = Date.now, maxQueueAge = 86400000 }) {
  if (connection.state !== "ready") { await store.defer(30000); return; }
  const sessionVersion = connection.sessionVersion;
  const receipt = await store.receipt();
  const request = newReceiptRequest(null, receipt);
  if (!request || request.provider !== "qr" || request.id !== task.requestId || receipt.id !== task.receiptId) {
    await store.finish("superseded"); return;
  }
  if (!await store.claim(request)) {
    await store.finish((await store.status())?.status || "failed"); return;
  }
  let submitting = false;
  try {
    await store.processing();
    if (!task.createdAt || now() - task.createdAt > maxQueueAge) {
      await store.patch({ status: "expired", failure: "queue_expired" });
      await store.finish("expired"); return;
    }
    if (!await store.isCurrent(request)) {
      await store.patch({ status: "superseded" }); await store.finish("superseded"); return;
    }
    const chatId = await connection.recipient(request.recipient);
    if (!chatId) {
      await store.patch({ status: "failed", failure: "not_on_whatsapp" });
      await store.finish("failed"); return;
    }
    const settings = await store.settings();
    const pdf = await renderPdf(receipt, settings, request.action);
    const media = makeMedia(pdf, receiptFilename(receipt, request.action));
    if (connection.state !== "ready") throw new Error("WhatsApp disconnected before submission");
    if (connection.sessionVersion !== sessionVersion) throw new Error("WhatsApp account changed before submission");
    if (connection.sender) await store.patch({ sender: connection.sender });
    if (!await store.beginSubmission(request)) {
      await store.patch({ status: "superseded" }); await store.finish("superseded"); return;
    }
    submitting = true;
    await store.submitting();
    const caption = `${settings.storeInfo?.name || "Shop"} | Bill #${receipt.billNumber ?? receipt.id}${request.action === "updated" ? " | Updated receipt" : ""}`.slice(0, 900);
    const messageId = await connection.send(chatId, media, caption, sessionVersion);
    await store.accept(messageId);
  } catch {
    if (submitting) {
      // sendMessage() may succeed in WhatsApp even if the response is lost.
      // No blind retries after crossing this boundary.
      await store.patch({ status: "uncertain", failure: "submission_unknown" });
      await store.finish((await store.status())?.status || "uncertain");
    } else {
      await store.patch({ status: "retrying", failure: "temporary_error" });
      const attempts = (await store.status())?.attempts || 1;
      await store.defer(Math.min(300000, 15000 * 2 ** (attempts - 1)));
    }
  }
}

export function ackStatus(ack) {
  return ({ [-1]: "failed", 0: "accepted", 1: "sent", 2: "delivered", 3: "read", 4: "read" })[ack] || null;
}

export function newerAck(previous, next) {
  if (!ackStatus(next)) return previous;
  if (previous == null) return next;
  return nextDeliveryStatus(ackStatus(previous), ackStatus(next)) ? next : previous;
}
