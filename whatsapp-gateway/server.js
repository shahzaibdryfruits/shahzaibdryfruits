import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadGatewayConfig } from "./config.js";
import { lockPrivateData } from "./private-data.js";
import { firebaseProjects, taskStore, recordAck } from "./firebase.js";
import { createConnection, receiptMedia } from "./client.js";
import { createGatewayHandler, adminAuthorizer } from "./http.js";
import { ReceiptQueue } from "./queue.js";
import { receiptPdf } from "../functions/whatsapp/pdf.js";
import { newerAck, ackStatus } from "./delivery.js";

async function start() {
  const config = loadGatewayConfig(process.env);
  const release = await lockPrivateData(config.dataDir);
  const projects = firebaseProjects(config);
  const sessions = new Map();
  for (const project of projects) {
    const sessionConfig = { ...config, dataDir: join(config.dataDir, project.projectId), projectId: project.projectId };
    const releaseSession = await lockPrivateData(sessionConfig.dataDir);
    const connection = createConnection(sessionConfig);
    // State names contain no QR data, credentials or customer information.
    connection.on("state", ({ state }) => console.log(`WhatsApp connection (${project.projectId}): ${state}.`));
    const earlyAcks = new Map();
    const warn = code => console.warn(`WhatsApp service (${project.projectId}): ${code}. Check the connection and Firebase permissions.`);
    connection.on("ack", (id, ack) => {
      if (!ackStatus(ack)) return;
      recordAck([project], id, ack).then(async found => {
        if (!found) {
          const latest = newerAck(earlyAcks.get(id)?.ack, ack);
          earlyAcks.set(id, { ack: latest, at: Date.now() });
          for (const [key, value] of earlyAcks) if (Date.now() - value.at > 120000 || earlyAcks.size > 200) earlyAcks.delete(key);
          // Close the race where acceptance committed just after the first index
          // lookup but before this early acknowledgement entered the buffer.
          if (await recordAck([project], id, latest)) earlyAcks.delete(id);
        }
      }).catch(() => warn("delivery_update_unavailable"));
    });
    const queue = new ReceiptQueue({
      projects: [project], connection, interval: config.interval, maxQueueAge: config.maxQueueAge,
      renderPdf: receiptPdf, makeMedia: receiptMedia, onError: warn,
      createStore: (project, task) => taskStore(project, task, async id => {
        const early = earlyAcks.get(id);
        if (early) { await recordAck([project], id, early.ack); earlyAcks.delete(id); }
      })
    });
    sessions.set(project.projectId, { connection, queue, release: releaseSession, config: sessionConfig });
  }
  const server = createServer(createGatewayHandler({ sessions, authorize: adminAuthorizer(projects), origins: config.origins, publicHostname: config.publicHostname }));
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 30;
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(config.port, config.host, resolve); });
  for (const { queue } of sessions.values()) queue.start();
  console.log(`WhatsApp QR service ready on ${config.host}:${config.port}. Open Admin Settings to connect. QR codes and account credentials are never logged.`);
  for (const [projectId, { connection, config: sessionConfig }] of sessions) {
    if (existsSync(join(sessionConfig.dataDir, "auth", "session-shop-receipts"))) connection.connect().catch(() => console.warn(`WhatsApp connection (${projectId}): session_restore_failed.`));
  }
  let closing = false;
  async function stop() {
    if (closing) return;
    closing = true;
    server.close(); server.closeIdleConnections();
    for (const session of sessions.values()) {
      await session.queue.stop();
      await session.connection.stop();
      await session.release();
    }
    await release();
    process.exit(0);
  }
  process.once("SIGTERM", stop); process.once("SIGINT", stop);
}

start().catch(error => {
  // Configuration errors are deliberately sanitized; never print raw browser,
  // Firebase, HTTP or authentication exceptions that may contain credentials.
  if (/^(Invalid |Configure |Firebase |Allowed |Install |Another |WhatsApp session|WhatsApp data)/.test(error.message)) console.error(error.message);
  else console.error("WhatsApp service could not start. Check its configuration, private data folder and port.");
  process.exitCode = 1;
});
