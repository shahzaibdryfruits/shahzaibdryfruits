import { whatsappLink, whatsappNumber } from "./contactLinks.js";

// This is a conservative application budget, not a WhatsApp API limit. URL
// limits differ between browsers/apps; long details are copied in full instead
// of silently truncating the account statement to fit a link.
export const WHATSAPP_LINK_BUDGET = 6000;

export function initialShareRecipient(phone, phone2) {
  if (whatsappNumber(phone)) return phone;
  if (whatsappNumber(phone2)) return phone2;
  return phone || phone2 || "";
}

export function whatsappSharePlan(phone, message = "") {
  const number = whatsappNumber(phone);
  const full = whatsappLink(number, String(message || ""));
  const needsCopy = Boolean(number) && full.length > WHATSAPP_LINK_BUDGET;
  return { number, canOpen: Boolean(number), needsCopy, url: needsCopy ? whatsappLink(number) : full };
}
