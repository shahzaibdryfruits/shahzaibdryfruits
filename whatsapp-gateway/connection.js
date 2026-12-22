import { EventEmitter } from "node:events";

export function withTimeout(promise, ms, label = "WhatsApp operation timed out") {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })]).finally(() => clearTimeout(timer));
}

export class WhatsAppConnection extends EventEmitter {
  constructor({ createClient, makeQr, now = Date.now, qrLifetime = 45000, reconnectDelay = 30000 }) {
    super();
    Object.assign(this, { createClient, makeQr, now, qrLifetime, reconnectDelay });
    this.state = "disconnected";
    this.manualStop = false;
  }
  status() {
    const expired = this.state === "qr" && this.qrExpiresAt <= this.now();
    return {
      state: expired ? "qr_expired" : this.state,
      sender: this.sender || null,
      qrDataUrl: !expired && this.state === "qr" ? this.qrDataUrl : null,
      qrExpiresAt: !expired && this.state === "qr" ? this.qrExpiresAt : null
    };
  }
  change(state) {
    this.state = state;
    if (state !== "qr") { this.qrDataUrl = null; this.qrExpiresAt = null; }
    this.emit("state", this.status());
  }
  async connect() {
    if (["ready", "connecting", "qr", "authenticated"].includes(this.state)) return this.status();
    clearTimeout(this.reconnectTimer);
    this.manualStop = false;
    this.change("connecting");
    const previous = this.client;
    this.client = null;
    if (previous) await previous.destroy().catch(() => {});
    if (this.manualStop) return this.status();
    const client = this.createClient();
    this.sessionVersion = (this.sessionVersion || 0) + 1;
    this.client = client;
    this.change("connecting");
    client.on("qr", async raw => {
      const sequence = this.qrSequence = (this.qrSequence || 0) + 1;
      try {
        const data = await this.makeQr(raw);
        if (sequence !== this.qrSequence || this.client !== client || this.manualStop || !["connecting", "qr"].includes(this.state)) return;
        this.qrDataUrl = data;
        this.qrExpiresAt = this.now() + this.qrLifetime;
        this.change("qr");
      } catch { this.change("error"); }
    });
    client.on("authenticated", () => { if (this.client === client) this.change("authenticated"); });
    client.on("ready", async () => {
      if (this.client !== client || this.manualStop) return;
      const number = String(client.info?.wid?.user || "");
      if (!/^[1-9]\d{6,14}$/.test(number)) {
        this.manualStop = true;
        this.change("wrong_sender");
        await client.logout().catch(() => {});
        await client.destroy().catch(() => {});
        if (this.client === client) this.client = null;
        return;
      }
      this.sender = number;
      this.change("ready");
    });
    client.on("auth_failure", () => {
      if (this.client !== client) return;
      this.manualStop = true;
      this.change("auth_failure");
    });
    client.on("disconnected", reason => {
      if (this.client !== client || this.manualStop) return;
      if (reason === "Max qrcode retries reached") {
        this.manualStop = true;
        this.change("qr_expired");
        return;
      }
      this.change("disconnected");
      this.reconnectTimer = setTimeout(() => { if (!this.manualStop) this.connect().catch(() => this.change("error")); }, this.reconnectDelay);
    });
    client.on("message_ack", (message, ack) => {
      if (this.client === client && this.state === "ready" && message.fromMe && message.id?._serialized) this.emit("ack", message.id._serialized, ack);
    });
    // Initialization can wait for a QR scan; do not hold the HTTP request open.
    Promise.resolve().then(() => client.initialize()).catch(() => {
      if (this.client === client && !this.manualStop) this.change(this.state === "qr" ? "qr_expired" : "error");
    });
    return this.status();
  }
  async disconnect() {
    this.manualStop = true;
    clearTimeout(this.reconnectTimer);
    const client = this.client;
    this.client = null;
    this.sender = null;
    this.change("disconnected");
    if (client) { await client.logout().catch(() => {}); await client.destroy().catch(() => {}); }
  }
  async stop() {
    this.manualStop = true;
    clearTimeout(this.reconnectTimer);
    const client = this.client;
    this.client = null;
    this.change("disconnected");
    if (client) await client.destroy().catch(() => {});
  }
  async recipient(number) {
    if (this.state !== "ready") throw new Error("WhatsApp is disconnected");
    const result = await withTimeout(this.client.getNumberId(number), 15000);
    if (this.state !== "ready") throw new Error("WhatsApp disconnected while checking the recipient");
    return result?._serialized || null;
  }
  async send(chatId, media, caption, sessionVersion = this.sessionVersion) {
    if (this.state !== "ready") throw new Error("WhatsApp is disconnected");
    if (sessionVersion !== this.sessionVersion) throw new Error("WhatsApp account changed during receipt preparation");
    const message = await withTimeout(this.client.sendMessage(chatId, media, { sendMediaAsDocument: true, caption }), 60000);
    if (!message?.id?._serialized) throw new Error("WhatsApp returned no message ID");
    return message.id._serialized;
  }
}
