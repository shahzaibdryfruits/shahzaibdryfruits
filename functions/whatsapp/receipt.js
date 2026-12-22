// No Firebase imports: this module is shared with browser contact/request
// helpers at build time (see sync-shared.mjs) and can be tested without a cloud.
import { whatsappNumber } from "./shared/contactLinks.js";
import { receiptRecipient } from "./shared/whatsappReceipt.js";
// Legacy Cloud API alternative only. QR sessions use each shop’s linked account.
export const WHATSAPP_SENDER = "923019866811";

export function newReceiptRequest(before, after) {
  const request = after?.whatsappRequest;
  if (!after || after.deletedAt || after.status === "deleted" || Number(after.returnTotal) > 0 || !request?.id || request.id === before?.whatsappRequest?.id) return null;
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(request.id)) return null;
  if (!["created", "updated"].includes(request.action)) return null;
  if (!Array.isArray(after.items) || !after.items.length) return null;
  const recipient = receiptRecipient(after);
  if (!recipient || request.recipient !== recipient || request.consentPhone !== recipient || after.whatsappConsentPhone !== recipient) return null;
  return { ...request, recipient };
}

export function loadConfig(env) {
  if (env.WHATSAPP_ENABLED !== "true") return null;
  if (!/^\d+$/.test(env.WHATSAPP_PHONE_NUMBER_ID || "") || !/^v\d+\.\d+$/.test(env.WHATSAPP_GRAPH_VERSION || "") ||
      !/^[a-z0-9_]+$/.test(env.WHATSAPP_TEMPLATE_NAME || "") || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(env.WHATSAPP_TEMPLATE_LANGUAGE || "")) return null;
  return {
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
    version: env.WHATSAPP_GRAPH_VERSION,
    template: env.WHATSAPP_TEMPLATE_NAME,
    language: env.WHATSAPP_TEMPLATE_LANGUAGE
  };
}

export function matchesSender(displayPhone) {
  return whatsappNumber(displayPhone) === WHATSAPP_SENDER;
}

export function receiptFilename(receipt, action) {
  const bill = String(receipt.billNumber ?? receipt.id ?? "receipt").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 70) || "receipt";
  return `bill-${bill}${action === "updated" ? "-updated" : ""}.pdf`;
}

export function templatePayload(config, receipt, request, mediaId, storeName, callbackData) {
  const singleLine = (value, fallback) => String(value || fallback).replace(/\s+/g, " ").trim().slice(0, 200);
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: request.recipient,
    type: "template",
    biz_opaque_callback_data: callbackData,
    template: {
      name: config.template,
      language: { code: config.language },
      components: [
        { type: "header", parameters: [{ type: "document", document: { id: mediaId, filename: receiptFilename(receipt, request.action) } }] },
        { type: "body", parameters: [storeName, receipt.billNumber ?? receipt.id, request.action === "updated" ? "updated" : "new"].map(value => ({ type: "text", text: singleLine(value, "Receipt") })) }
      ]
    }
  };
}

// Never say a number is absent from WhatsApp based on 131026: Meta also uses
// that code for other undeliverable cases (including blocked recipients).
export function publicFailure(error) {
  if (error?.code === "wrong_sender") return "configuration";
  const code = Number(error?.code);
  if (code === 131026) return "undeliverable";
  if ([190, 10, 200, 131005, 133010, 132001, 132000, 132015, 132016].includes(code)) return "configuration";
  if ([130429, 131048, 131056].includes(code)) return "rate_limit";
  return "provider_error";
}

export function nextDeliveryStatus(current, next) {
  const rank = { accepted: 0, sent: 1, failed: 2, delivered: 3, read: 4 };
  if (!(next in rank)) return null;
  return (rank[next] >= (rank[current] ?? -1)) ? next : null;
}
