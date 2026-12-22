import { existsSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";

export function gatewayProjects(env) {
  const projects = (env.WHATSAPP_FIREBASE_PROJECTS || "").split(",").map(s => s.trim()).filter(Boolean);
  if (!projects.length || projects.length > 4 || new Set(projects).size !== projects.length || projects.some(p => !/^[a-z][a-z0-9-]{4,48}[a-z0-9]$/.test(p))) throw new Error("Invalid Firebase project list");
  return projects;
}

export function loadPairingConfig(env, cwd = process.cwd()) {
  const projects = gatewayProjects(env);
  const projectId = env.WHATSAPP_PAIR_PROJECT || (projects.length === 1 ? projects[0] : "");
  if (!projects.includes(projectId)) throw new Error("Configure WHATSAPP_PAIR_PROJECT with the shop's Firebase project ID before pairing");
  return {
    projectId, dataDir: join(resolve(cwd, env.WHATSAPP_DATA_DIR || "./data"), projectId),
    chromePath: findChrome(env.WHATSAPP_CHROME_PATH), noSandbox: env.WHATSAPP_CHROME_NO_SANDBOX === "true"
  };
}

export function loadGatewayConfig(env, cwd = process.cwd()) {
  const host = env.WHATSAPP_HOST || "127.0.0.1";
  const port = Number(env.WHATSAPP_PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid WHATSAPP_PORT");
  const projects = gatewayProjects(env);
  let files = {};
  try { files = JSON.parse(env.WHATSAPP_CREDENTIAL_FILES || "{}"); } catch { throw new Error("WHATSAPP_CREDENTIAL_FILES must be a JSON map of project IDs to private key file paths"); }
  const credentials = {};
  for (const project of projects) {
    if (files[project]) {
      let key;
      try { key = JSON.parse(readFileSync(resolve(cwd, files[project]), "utf8")); }
      catch { throw new Error(`Firebase Admin SDK key is missing or unreadable for ${project}`); }
      if (key.project_id !== project || !key.private_key || !key.client_email) throw new Error(`Firebase key does not match project ${project}`);
      credentials[project] = key;
    } else if (env.WHATSAPP_USE_ADC !== "true") {
      throw new Error(`Configure the Firebase Admin SDK key for ${project}, or WHATSAPP_USE_ADC=true with a permitted IAM identity`);
    }
  }
  const origins = (env.WHATSAPP_ALLOWED_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174").split(",").map(s => s.trim()).filter(Boolean);
  if (!origins.length || origins.some(origin => {
    try {
      const url = new URL(origin);
      return url.origin !== origin || !(url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)));
    } catch { return true; }
  })) throw new Error("Allowed origins must be exact HTTPS URLs or localhost HTTP URLs, without trailing slashes");
  const interval = Number(env.WHATSAPP_SEND_INTERVAL_MS || 5000);
  const hours = Number(env.WHATSAPP_MAX_QUEUE_AGE_HOURS || 24);
  if (!Number.isFinite(interval) || interval < 3000 || !Number.isFinite(hours) || hours <= 0 || hours > 72) throw new Error("Invalid queue timing configuration");
  let publicHostname;
  if (env.WHATSAPP_PUBLIC_URL) {
    const url = new URL(env.WHATSAPP_PUBLIC_URL);
    if (url.protocol !== "https:" || url.origin !== env.WHATSAPP_PUBLIC_URL) throw new Error("Invalid WHATSAPP_PUBLIC_URL; use an exact HTTPS origin");
    publicHostname = url.hostname;
  }
  return {
    host, port, projects, credentials, origins, publicHostname,
    dataDir: resolve(cwd, env.WHATSAPP_DATA_DIR || "./data"),
    chromePath: findChrome(env.WHATSAPP_CHROME_PATH), noSandbox: env.WHATSAPP_CHROME_NO_SANDBOX === "true",
    interval, maxQueueAge: hours * 3600000
  };
}

export function findChrome(explicit) {
  const paths = explicit ? [explicit] : ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"];
  const found = paths.find(p => existsSync(p));
  if (!found) throw new Error("Install Chrome/Chromium and set WHATSAPP_CHROME_PATH to its executable");
  return found;
}
