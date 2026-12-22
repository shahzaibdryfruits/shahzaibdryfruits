import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, stat, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lockPrivateData } from "../private-data.js";
import { gatewayProjects, loadGatewayConfig, loadPairingConfig } from "../config.js";

test("the browser profile directory is owner-only and a second gateway cannot share its session", async () => {
  const original = process.umask();
  const dir = await mkdtemp(join(tmpdir(), "qr-private-test-"));
  try {
    const release = await lockPrivateData(dir);
    assert.equal((await stat(dir)).mode & 0o777, 0o700);
    assert.equal((await stat(join(dir, "gateway.lock"))).mode & 0o777, 0o600);
    await assert.rejects(lockPrivateData(dir), /already running/);
    await release();
    const again = await lockPrivateData(dir); await again();
    const alias = `${dir}-alias`; await symlink(dir, alias);
    await assert.rejects(lockPrivateData(alias), /symbolic link/);
    await rm(alias);
  } finally { process.umask(original); await rm(dir, { recursive: true, force: true }); }
});

test("wildcard origins and missing project credentials are rejected before starting the service", () => {
  assert.throws(() => loadGatewayConfig({ WHATSAPP_FIREBASE_PROJECTS: "shop-test-one,shop-test-two", WHATSAPP_ALLOWED_ORIGINS: "*", WHATSAPP_USE_ADC: "true" }), /Allowed origins/);
  assert.throws(() => loadGatewayConfig({ WHATSAPP_FIREBASE_PROJECTS: "shop-test-one,shop-test-two" }), /Configure the Firebase Admin SDK key/);
  assert.throws(() => loadGatewayConfig({ WHATSAPP_FIREBASE_PROJECTS: "https://evil.example", WHATSAPP_USE_ADC: "true" }), /Invalid Firebase/);
  assert.throws(() => loadGatewayConfig({ WHATSAPP_FIREBASE_PROJECTS: "shop-test-one,shop-test-two", WHATSAPP_USE_ADC: "true", WHATSAPP_SEND_INTERVAL_MS: "-1" }), /timing/);
});

test("keyless ADC mode configures both projects without service-account key files", () => {
  const config = loadGatewayConfig({ WHATSAPP_FIREBASE_PROJECTS: "shop-test-one,shop-test-two",
    WHATSAPP_USE_ADC: "true",
    WHATSAPP_CREDENTIAL_FILES: "{}",
    // Only validate configuration; do not launch a browser or request a token.
    WHATSAPP_CHROME_PATH: process.execPath
  });
  assert.deepEqual(config.projects, ["shop-test-one", "shop-test-two"]);
  assert.deepEqual(config.credentials, {});
});

test("pairing requires an explicit shop and cannot open another shop's profile or traverse paths", () => {
  const env = { WHATSAPP_FIREBASE_PROJECTS: "shop-test-one,shop-test-two", WHATSAPP_CHROME_PATH: process.execPath };
  assert.throws(() => loadPairingConfig(env), /WHATSAPP_PAIR_PROJECT/);
  const first = loadPairingConfig({ ...env, WHATSAPP_PAIR_PROJECT: "shop-test-one" });
  const second = loadPairingConfig({ ...env, WHATSAPP_PAIR_PROJECT: "shop-test-two" });
  assert.notEqual(first.dataDir, second.dataDir);
  assert.ok(first.dataDir.endsWith("/shop-test-one"));
  assert.ok(second.dataDir.endsWith("/shop-test-two"));
  assert.throws(() => loadPairingConfig({ ...env, WHATSAPP_PAIR_PROJECT: "../shop-test-two" }), /WHATSAPP_PAIR_PROJECT/);
  assert.throws(() => loadGatewayConfig({ ...env, WHATSAPP_USE_ADC: "true", WHATSAPP_FIREBASE_PROJECTS: "shop-test-two,shop-test-two" }), /Invalid Firebase/);
});

test("Shahzaib gateway requires an explicit project and never defaults to another shop", () => {
  assert.throws(() => gatewayProjects({}), /Invalid Firebase/);
  assert.deepEqual(gatewayProjects({ WHATSAPP_FIREBASE_PROJECTS: "shahzaib-test-shop" }), ["shahzaib-test-shop"]);
});
