import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { WhatsAppConnection, withTimeout } from "../connection.js";

const tick = () => new Promise(resolve => setImmediate(resolve));
function setup() {
  const clients = [];
  let now = 1000;
  const connection = new WhatsAppConnection({
    now: () => now,
    makeQr: async raw => `data:image/png;base64,${Buffer.from(raw).toString("base64")}`,
    createClient() {
      const client = new EventEmitter();
      client.info = { wid: { user: "923019866811" } };
      client.initialize = async () => {};
      client.destroy = async () => { client.destroyed = true; };
      client.logout = async () => { client.loggedOut = true; };
      client.getNumberId = async () => ({ _serialized: "923001234567@c.us" });
      client.sendMessage = async (...args) => { client.sent = args; return { id: { _serialized: "msg1" } }; };
      clients.push(client);
      return client;
    }
  });
  return { connection, clients, advance: delta => { now += delta; } };
}

test("QR is refreshed privately, expires, and is cleared as soon as authentication starts", async () => {
  const h = setup();
  await h.connection.connect();
  h.clients[0].emit("qr", "private-qr"); await tick();
  assert.equal(h.connection.status().state, "qr");
  assert.ok(h.connection.status().qrDataUrl.startsWith("data:image/png"));
  assert.ok(!JSON.stringify(h.connection.status()).includes("private-qr"));
  h.advance(45001);
  assert.equal(h.connection.status().state, "qr_expired");
  assert.equal(h.connection.status().qrDataUrl, null);
  h.clients[0].emit("authenticated");
  assert.equal(h.connection.status().qrDataUrl, null);
  h.clients[0].emit("ready");
  assert.equal(h.connection.state, "ready");
  await h.connection.stop();
});

test("concurrent connect clicks create only one browser, while logout and shutdown have distinct behavior", async () => {
  const h = setup();
  await Promise.all([h.connection.connect(), h.connection.connect()]);
  assert.equal(h.clients.length, 1);
  await h.connection.stop();
  assert.equal(h.clients[0].loggedOut, undefined);
  assert.equal(h.clients[0].destroyed, true);
  await h.connection.connect();
  await h.connection.disconnect();
  assert.equal(h.clients[1].loggedOut, true);
  assert.equal(h.connection.status().qrDataUrl, null);
});

test("an invalid linked account is logged out and can never send a receipt", async () => {
  const h = setup();
  await h.connection.connect();
  h.clients[0].info.wid.user = "invalid";
  h.clients[0].emit("ready"); await tick();
  assert.equal(h.connection.state, "wrong_sender");
  assert.equal(h.clients[0].loggedOut, true);
  assert.equal(h.clients[0].destroyed, true);
  await assert.rejects(h.connection.send("someone", {}, "caption"));
  await h.connection.stop();
});

test("each shop accepts its scanned account and disconnecting one leaves the other connected", async () => {
  const first = setup(); const second = setup();
  assert.equal(first.connection.status().sender, null);
  await first.connection.connect(); await second.connection.connect();
  second.clients[0].info.wid.user = "923001234567";
  first.clients[0].emit("ready"); second.clients[0].emit("ready");
  assert.equal(first.connection.status().sender, "923019866811");
  assert.equal(second.connection.status().sender, "923001234567");
  await first.connection.disconnect();
  assert.equal(first.connection.status().sender, null);
  assert.equal(second.connection.state, "ready");
  assert.equal(second.clients[0].loggedOut, undefined);
  await second.connection.stop();
});

test("a receipt prepared before re-pairing cannot send from the replacement session", async () => {
  const h = setup(); await h.connection.connect(); h.clients[0].emit("ready");
  const version = h.connection.sessionVersion;
  await h.connection.disconnect(); await h.connection.connect();
  h.clients[1].info.wid.user = "923001234567"; h.clients[1].emit("ready");
  await assert.rejects(h.connection.send("recipient", {}, "bill", version), /account changed/);
  assert.equal(h.clients[1].sent, undefined);
  await h.connection.stop();
});

test("registered-number checks and document sending require a ready connection", async () => {
  const h = setup();
  await assert.rejects(h.connection.recipient("923001234567"));
  await h.connection.connect(); h.clients[0].emit("ready");
  assert.equal(await h.connection.recipient("923001234567"), "923001234567@c.us");
  assert.equal(await h.connection.send("923001234567@c.us", { pdf: true }, "Bill #1"), "msg1");
  assert.deepEqual(h.clients[0].sent[2], { sendMediaAsDocument: true, caption: "Bill #1" });
  await h.connection.stop();
});

test("only this session's own outgoing acknowledgements are forwarded", async () => {
  const h = setup();
  const acks = [];
  h.connection.on("ack", (...args) => acks.push(args));
  await h.connection.connect(); h.clients[0].emit("ready");
  h.clients[0].emit("message_ack", { fromMe: false, id: { _serialized: "incoming" } }, 2);
  h.clients[0].emit("message_ack", { fromMe: true, id: { _serialized: "outgoing" } }, 2);
  assert.deepEqual(acks, [["outgoing", 2]]);
  await h.connection.stop();
});

test("hung operations time out without leaving an active timer", async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 5), /timed out/);
  assert.equal(await withTimeout(Promise.resolve("ok"), 5), "ok");
});

test("an exhausted QR session reports expiry without an infinite reconnect loop", async () => {
  const h = setup();
  await h.connection.connect();
  h.clients[0].emit("qr", "one-time-code"); await tick();
  h.clients[0].emit("disconnected", "Max qrcode retries reached");
  assert.equal(h.connection.status().state, "qr_expired");
  assert.equal(h.connection.status().qrDataUrl, null);
  assert.equal(h.connection.reconnectTimer, undefined);
  await h.connection.stop();
});
