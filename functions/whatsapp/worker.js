import { newReceiptRequest, publicFailure, receiptFilename, templatePayload } from "./receipt.js";
import { MetaError } from "./meta.js";

// Sending to Meta is not transactional with Firestore. Once submission starts,
// a timeout/crash is ambiguous; do not automatically resend and charge/message
// the customer twice. Webhooks can resolve that state if Meta accepted it.
export async function deliverReceipt({ before, receipt, receiptId, projectId, config, token, store, meta, renderPdf }) {
  const request = newReceiptRequest(before, receipt);
  if (!request) return;
  if (!await store.claim(request)) return;
  let submitting = false;
  try {
    if (!config || !token) {
      await store.patch({ status: "not_configured" });
      return;
    }
    if (!await store.isCurrent(request)) {
      await store.patch({ status: "superseded" });
      return;
    }
    await meta.verifySender();
    const settings = await store.settings();
    const pdf = await renderPdf(receipt, settings, request.action);
    const mediaId = await meta.upload(pdf, receiptFilename(receipt, request.action));
    // Check again after external calls. An edited/deleted bill or withdrawn
    // customer permission must stop an older queued receipt before submission.
    if (!await store.beginSubmission(request)) {
      await store.patch({ status: "superseded" });
      return;
    }
    submitting = true;
    const callback = JSON.stringify({ projectId, receiptId, requestId: request.id });
    const payload = templatePayload(config, receipt, request, mediaId, settings.storeInfo?.name || "Shop", callback);
    const messageId = await meta.send(payload);
    await store.accept(messageId);
  } catch (error) {
    const rejected = error instanceof MetaError && error.status >= 400 && error.status < 500;
    if (submitting && !rejected) {
      await store.patch({ status: "uncertain", failure: "submission_unknown" });
      return;
    }
    if (rejected) {
      if (error.status === 429 || publicFailure(error) === "rate_limit") {
        await store.patch({ status: "retrying", failure: "rate_limit" });
        throw error;
      }
      await store.patch({ status: "failed", failure: publicFailure(error), errorCode: String(error.code) });
      return;
    }
    // Pre-submission networking/Firestore failures are safe to retry. The
    // persistent claim caps attempts so a bad PDF cannot retry for days.
    await store.patch({ status: "retrying", failure: "temporary_error" });
    throw error;
  }
}
