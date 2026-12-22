// Local numbers default to Pakistan; explicit international country codes survive.
export function whatsappNumber(raw) {
  const value = String(raw || "").trim();
  let digits = value.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (!value.startsWith("+") && digits.startsWith("0")) digits = `92${digits.slice(1)}`;
  else if (!value.startsWith("+") && /^3\d{9}$/.test(digits)) digits = `92${digits}`;
  return /^[1-9]\d{6,14}$/.test(digits) ? digits : "";
}

export function whatsappLink(phone, text = "") {
  const to = whatsappNumber(phone);
  if (!to) return "";
  return `https://wa.me/${to}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export function callLink(phone) {
  const to = whatsappNumber(phone);
  return to ? `tel:+${to}` : "";
}

export function smsLink(phone, text = "", userAgent = globalThis.navigator?.userAgent || "") {
  const to = whatsappNumber(phone);
  if (!to) return "";
  const isIOS = /iPad|iPhone|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && (globalThis.navigator?.maxTouchPoints || 0) > 1);
  return `sms:+${to}${text ? `${isIOS ? "&" : "?"}body=${encodeURIComponent(text)}` : ""}`;
}
