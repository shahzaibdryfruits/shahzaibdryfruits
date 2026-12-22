export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function adminAuthorizer(projects) {
  const allowed = new Map(projects.map(p => [p.projectId, p]));
  return async req => {
    const project = allowed.get(req.headers["x-firebase-project"]);
    const bearer = req.headers.authorization;
    if (!project || typeof bearer !== "string" || bearer.length > 8192 || !bearer.startsWith("Bearer ")) throw new HttpError(401, "Sign in as an administrator");
    let claims;
    try { claims = await project.auth.verifyIdToken(bearer.slice(7), true); }
    catch { throw new HttpError(401, "Sign in again"); }
    if (!claims.uid || claims.aud !== project.projectId) throw new HttpError(401, "Invalid account");
    const admin = await project.db.doc(`admins/${claims.uid}`).get();
    if (!admin.exists) throw new HttpError(403, "Administrator access required");
    return { uid: claims.uid, projectId: project.projectId };
  };
}

export function createGatewayHandler({ sessions, authorize, origins, publicHostname, now = Date.now }) {
  const limits = new Map();
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store, private");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Vary", "Origin");
    const json = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    try {
      // Protect loopback deployment from DNS rebinding. A direct local gateway
      // is addressed by localhost/127.0.0.1; public HTTPS uses its configured origin.
      const host = String(req.headers.host || "").split(":")[0];
      const socketLocal = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket?.localAddress);
      if (socketLocal && !["localhost", "127.0.0.1", publicHostname].filter(Boolean).includes(host)) throw new HttpError(403, "Invalid local host");
      const origin = req.headers.origin;
      if (origin && !origins.includes(origin)) throw new HttpError(403, "Origin not allowed");
      if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
      if (req.method === "OPTIONS") {
        if (!origin) throw new HttpError(403, "Origin required");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, X-Firebase-Project");
        res.setHeader("Access-Control-Max-Age", "300");
        if (socketLocal && req.headers["access-control-request-private-network"] === "true") res.setHeader("Access-Control-Allow-Private-Network", "true");
        res.writeHead(204); res.end(); return;
      }
      if (req.url === "/health" && req.method === "GET") { json(200, { ok: true }); return; }
      const match = /^\/api\/whatsapp\/(status|connect|disconnect)$/.exec(req.url || "");
      if (!match) throw new HttpError(404, "Not found");
      const action = match[1];
      if (req.method !== (action === "status" ? "GET" : "POST")) throw new HttpError(405, "Method not allowed");
      // No messages, file URLs, phone numbers or browser arguments are accepted
      // from an HTTP caller. Only the Firestore receipt queue can send PDFs.
      if (req.headers["transfer-encoding"] || Number(req.headers["content-length"] || 0) > 0) throw new HttpError(400, "Request body not accepted");
      const admin = await authorize(req);
      // Select only after token audience and project admin membership checks.
      // A header alone must never select another shop's QR or connection.
      const session = sessions.get(admin.projectId);
      if (!session) throw new HttpError(403, "Shop connection unavailable");
      const { connection, queue } = session;
      const key = `${admin.projectId}/${admin.uid}`;
      if (limits.size > 1000) for (const [id, record] of limits) if (record.until < now()) limits.delete(id);
      const count = limits.get(key) || { until: now() + 60000, reads: 0, writes: 0 };
      if (count.until < now()) { count.until = now() + 60000; count.reads = 0; count.writes = 0; }
      if (action === "status") count.reads++; else count.writes++;
      limits.set(key, count);
      if (count.reads > 60 || count.writes > 8) throw new HttpError(429, "Wait a moment before trying again");
      if (action === "connect") await connection.connect();
      if (action === "disconnect") await connection.disconnect();
      json(200, { ...connection.status(), projectId: admin.projectId, queueReady: queue.health.get(admin.projectId) === true });
    } catch (error) {
      json(error instanceof HttpError ? error.status : 503, { error: error instanceof HttpError ? error.message : "WhatsApp connection temporarily unavailable" });
    }
  };
}
