import { whatsappNumber } from "./contactLinks.js";

// Send to one explicitly consented contact, never both numbers or a guessed
// alternative when WhatsApp rejects the chosen recipient.
export function receiptRecipient(receipt) {
  return whatsappNumber(receipt.customerPhone || receipt.customerPhone2);
}

export function makeWhatsAppRequest(receipt, consentPhone, action, requestId) {
  const recipient = receiptRecipient(receipt);
  if (!recipient || consentPhone !== recipient) return null;
  return { id: requestId, action, recipient, consentPhone: recipient, provider: "qr" };
}

// The request and outbox entry are written in the same bill batch. A browser
// closing immediately after checkout must not lose the automatic send.
export function whatsappQueueEntry(receiptId, request, timestamp) {
  if (!request || request.provider !== "qr") return null;
  return {
    id: `${receiptId}_${request.id}`,
    data: { receiptId, requestId: request.id, state: "pending", createdAt: timestamp }
  };
}
