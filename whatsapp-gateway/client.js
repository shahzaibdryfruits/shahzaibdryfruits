import wwebjs from "whatsapp-web.js";
import QRCode from "qrcode";
import { join } from "node:path";
import { WhatsAppConnection } from "./connection.js";

export function createConnection(config) {
  const { Client, LocalAuth } = wwebjs;
  return new WhatsAppConnection({
    makeQr: raw => QRCode.toDataURL(raw, { errorCorrectionLevel: "M", margin: 3, width: 360 }),
    createClient: () => new Client({
      authStrategy: new LocalAuth({ clientId: "shop-receipts", dataPath: join(config.dataDir, "auth") }),
      webVersionCache: { type: "local", path: join(config.dataDir, "web-cache") },
      deviceName: `Shop Receipts ${config.projectId}`, qrMaxRetries: 8, authTimeoutMs: 60000,
      takeoverOnConflict: false,
      puppeteer: {
        executablePath: config.chromePath, headless: true,
        args: config.noSandbox ? ["--no-sandbox", "--disable-setuid-sandbox"] : []
      }
    })
  });
}

export function receiptMedia(buffer, filename) {
  return new wwebjs.MessageMedia("application/pdf", buffer.toString("base64"), filename);
}
