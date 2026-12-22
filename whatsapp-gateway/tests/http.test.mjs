import test from "node:test";
import assert from "node:assert/strict";
import { createGatewayHandler, adminAuthorizer, HttpError } from "../http.js";

function request(handler, overrides = {}) {
  const req = { method: "GET", url: "/api/whatsapp/status", headers: { origin: "https://shop.example", host: "localhost:8787", authorization: "Bearer valid", "x-firebase-project": "shop-one" }, socket: { localAddress: "127.0.0.1" }, ...overrides };
  return new Promise(resolve => {
    const response = { headers: {}, setHeader(key, value) { this.headers[key] = value; }, writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); }, end(body) { resolve({ status: this.status, headers: this.headers, body: body ? JSON.parse(body) : null }); } };
    handler(req, response);
  });
}
function setup() {
  let actions = 0;
  const connection = { status: () => ({ state: "qr", sender: "923019866811", qrDataUrl: "data:image/png;base64,QR" }), async connect() { actions++; }, async disconnect() { actions++; } };
  const handler = createGatewayHandler({ sessions: new Map([["shop-one", { connection, queue: { health: new Map([["shop-one", true]]) } }]]), origins: ["https://shop.example"], authorize: async req => {
    if (req.headers.authorization !== "Bearer valid") throw new HttpError(401, "Sign in");
    return { uid: "admin1", projectId: "shop-one" };
  } });
  return { handler, actions: () => actions };
}

test("unauthenticated and cross-origin callers cannot see a QR or change the connection", async () => {
  const h = setup();
  const unauthorized = await request(h.handler, { headers: { host: "localhost:8787" } });
  assert.equal(unauthorized.status, 401);
  assert.ok(!JSON.stringify(unauthorized.body).includes("qrDataUrl"));
  const crossOrigin = await request(h.handler, { method: "POST", url: "/api/whatsapp/connect", headers: { origin: "https://evil.example", host: "localhost:8787", authorization: "Bearer valid" } });
  assert.equal(crossOrigin.status, 403);
  assert.equal(h.actions(), 0);
});

test("authorized admins get uncached QR responses and explicit connect/disconnect controls", async () => {
  const h = setup();
  const status = await request(h.handler);
  assert.equal(status.status, 200);
  assert.equal(status.body.state, "qr");
  assert.equal(status.headers["Cache-Control"], "no-store, private");
  assert.equal(status.headers["Access-Control-Allow-Origin"], "https://shop.example");
  assert.equal(status.headers["Access-Control-Allow-Credentials"], undefined);
  assert.equal((await request(h.handler, { method: "POST", url: "/api/whatsapp/connect" })).status, 200);
  assert.equal((await request(h.handler, { method: "POST", url: "/api/whatsapp/disconnect" })).status, 200);
  assert.equal(h.actions(), 2);
});

test("there is no arbitrary-send endpoint, no accepted request body, and local DNS rebinding is rejected", async () => {
  const h = setup();
  assert.equal((await request(h.handler, { method: "POST", url: "/api/send" })).status, 404);
  assert.equal((await request(h.handler, { method: "POST", url: "/api/whatsapp/connect", headers: { host: "localhost", authorization: "Bearer valid", "content-length": "100" } })).status, 400);
  assert.equal((await request(h.handler, { headers: { host: "evil.example:8787", authorization: "Bearer valid" } })).status, 403);
  assert.equal(h.actions(), 0);
  const health = await request(h.handler, { url: "/health", headers: { host: "localhost" } });
  assert.deepEqual(health.body, { ok: true });
});

test("the authenticated mutation limit prevents repeated connection resets", async () => {
  const h = setup();
  for (let i = 0; i < 8; i++) assert.equal((await request(h.handler, { method: "POST", url: "/api/whatsapp/connect" })).status, 200);
  assert.equal((await request(h.handler, { method: "POST", url: "/api/whatsapp/connect" })).status, 429);
  assert.equal(h.actions(), 8);
});

test("Firebase authorization checks token revocation, project audience and the actual admin record", async () => {
  let isAdmin = true;
  let revokedCheck;
  const project = { projectId: "shop-one", auth: { async verifyIdToken(token, revoked) { revokedCheck = revoked; return { uid: "uid1", aud: "shop-one" }; } }, db: { doc(path) { assert.equal(path, "admins/uid1"); return { get: async () => ({ exists: isAdmin }) }; } } };
  const authorize = adminAuthorizer([project]);
  const req = { headers: { authorization: "Bearer valid", "x-firebase-project": "shop-one" } };
  assert.deepEqual(await authorize(req), { uid: "uid1", projectId: "shop-one" });
  assert.equal(revokedCheck, true);
  isAdmin = false;
  await assert.rejects(authorize(req), error => error.status === 403);
  await assert.rejects(authorize({ headers: { ...req.headers, "x-firebase-project": "other" } }), error => error.status === 401);
  project.auth.verifyIdToken = async () => ({ uid: "uid1", aud: "other" });
  await assert.rejects(authorize(req), error => error.status === 401);
});

test("admins see and change only their authenticated project's session and queue health", async () => {
  function session(sender, healthy) {
    return { connection: { status: () => ({ state: "qr", sender, qrDataUrl: `data:image/png;base64,${sender}` }),
      connect: async function () { this.connects = (this.connects || 0) + 1; },
      disconnect: async function () { this.disconnects = (this.disconnects || 0) + 1; }
    }, queue: { health: new Map([[sender === "one" ? "shop-one" : "shop-two", healthy]]) } };
  }
  const first = session("one", true); const second = session("two", false);
  const sessions = new Map([["shop-one", first], ["shop-two", second]]);
  const handler = createGatewayHandler({ sessions, origins: ["https://shop.example"],
    authorize: async req => ({ uid: "admin", projectId: req.headers.authorization === "Bearer second" ? "shop-two" : "shop-one" }) });
  // A forged project header does not override the verified token's project.
  const status = await request(handler, { headers: { host: "localhost", authorization: "Bearer valid", "x-firebase-project": "shop-two" } });
  assert.equal(status.body.sender, "one");
  assert.equal(status.body.projectId, "shop-one"); assert.equal(status.body.queueReady, true);
  await request(handler, { method: "POST", url: "/api/whatsapp/disconnect" });
  assert.equal(first.connection.disconnects, 1); assert.equal(second.connection.disconnects, undefined);
  const other = await request(handler, { method: "POST", url: "/api/whatsapp/connect", headers: { host: "localhost", authorization: "Bearer second" } });
  assert.equal(other.body.sender, "two"); assert.equal(other.body.queueReady, false);
  assert.equal(first.connection.connects, undefined); assert.equal(second.connection.connects, 1);
});
