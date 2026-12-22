import { auth, firebaseConfig } from "../firebase.js";

export function gatewayBase(raw = import.meta.env.VITE_WHATSAPP_GATEWAY_URL || "http://127.0.0.1:8787") {
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash || !["", "/"].includes(url.pathname) ||
    !(url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) {
    throw new Error("Invalid WhatsApp connection URL");
  }
  return url.origin;
}

export async function whatsappGateway(action = "status", signal) {
  if (!auth?.currentUser) throw new Error("Sign in as an administrator first");
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(`${gatewayBase()}/api/whatsapp/${action}`, {
    method: action === "status" ? "GET" : "POST",
    headers: { Authorization: `Bearer ${token}`, "X-Firebase-Project": firebaseConfig.projectId },
    signal: signal || AbortSignal.timeout(10000), cache: "no-store", credentials: "omit", redirect: "error"
  });
  if (response.status === 401 || response.status === 403) throw new Error("waConnectAccessDenied");
  if (!response.ok) throw new Error("waConnectUnavailable");
  const result = await response.json();
  if (result.projectId !== firebaseConfig.projectId) throw new Error("waConnectAccessDenied");
  return result;
}
