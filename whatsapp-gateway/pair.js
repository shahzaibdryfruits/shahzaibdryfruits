import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { lockPrivateData } from "./private-data.js";
import { loadPairingConfig } from "./config.js";
import { createConnection } from "./client.js";
import { writePairingPage } from "./local-pairing-page.js";

// Local pairing-only command: no Firebase keys, HTTP listener or receipt sends.
// It shares the same protected profile with the production gateway.
const config = loadPairingConfig(process.env);
const release = await lockPrivateData(config.dataDir);
const pagePath = await writePairingPage(config.dataDir, config.projectId);
console.log(`Open the automatically refreshing local QR page: ${pagePath}`);
const connection = createConnection(config);
const imagePath = join(config.dataDir, "pairing-qr.png");
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  await connection.stop();
  await unlink(imagePath).catch(() => {});
  await release();
  process.exit(code);
}
connection.on("state", async status => {
  if (status.state === "qr") {
    await writeFile(imagePath, Buffer.from(status.qrDataUrl.split(",")[1], "base64"), { mode: 0o600 });
    console.log(`Pairing QR refreshed: ${imagePath}`);
    console.log(`For ${config.projectId}, use that shop's WhatsApp: Settings > Linked devices > Link a device. Scan the local image. No receipts are sent by this command.`);
  } else {
    await unlink(imagePath).catch(() => {});
    if (status.state === "ready") {
      console.log(`${config.projectId} linked successfully. The session is saved privately; start the gateway after configuring Firebase access.`);
      // Allow Chrome's authentication profile writes to settle before closing.
      setTimeout(() => stop(), 2000);
    } else if (status.state === "qr_expired") {
      console.log("Pairing code expired. Run npm run whatsapp:pair again when your phone is ready.");
      setTimeout(() => stop(1), 1000);
    } else if (["wrong_sender", "auth_failure", "error"].includes(status.state)) {
      console.error(`Pairing stopped: ${status.state}. Check this shop's WhatsApp account and try again.`);
      setTimeout(() => stop(1), 1000);
    }
  }
});
process.once("SIGINT", () => stop()); process.once("SIGTERM", () => stop());
await connection.connect();
