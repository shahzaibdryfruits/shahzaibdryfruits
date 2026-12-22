import { matchesSender } from "./receipt.js";

export class MetaError extends Error {
  constructor(code, status) {
    super("WhatsApp rejected the request.");
    this.code = code;
    this.status = status;
  }
}

export function createMetaClient(config, token, fetchImpl = fetch) {
  const base = `https://graph.facebook.com/${config.version}/${config.phoneNumberId}`;
  async function request(path, options = {}) {
    const response = await fetchImpl(`${base}${path}`, {
      ...options, headers: { Authorization: `Bearer ${token}`, ...options.headers }, signal: AbortSignal.timeout(25000)
    });
    const data = await response.json();
    if (!response.ok || data.error) throw new MetaError(data.error?.code || 0, response.status);
    return data;
  }
  return {
    async verifySender() {
      const data = await request("?fields=display_phone_number");
      if (!matchesSender(data.display_phone_number)) throw new MetaError("wrong_sender", 400);
    },
    async upload(pdf, filename) {
      const body = new FormData();
      body.set("messaging_product", "whatsapp");
      body.set("type", "application/pdf");
      body.set("file", new Blob([pdf], { type: "application/pdf" }), filename);
      const data = await request("/media", { method: "POST", body });
      if (!data.id) throw new MetaError("missing_media_id", 502);
      return data.id;
    },
    async send(payload) {
      const data = await request("/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!data.messages?.[0]?.id) throw new Error("WhatsApp returned no message ID.");
      return data.messages[0].id;
    }
  };
}
