import { loadGatewayConfig } from "./config.js";
import { firebaseProjects } from "./firebase.js";
import { withTimeout } from "./connection.js";

// Read-only preflight. Never print credentials, user records or provider bodies.
function failure(error) {
  const message = String(error?.message || "");
  if (/iamcredentials.googleapis.com.*(?:disabled|not.*used)|(?:disabled|not.*used).*iamcredentials.googleapis.com/is.test(message)) return "iam_credentials_api_disabled";
  if (/iam.serviceAccounts.getAccessToken|serviceAccountTokenCreator|impersonat.*denied/is.test(message)) return "service_account_token_creator_permission_required";
  if (/identitytoolkit.googleapis.com.*(?:disabled|not.*used)/is.test(message)) return "firebase_auth_api_disabled";
  if (/quota project|serviceusage.services.use/is.test(message)) return "quota_project_permission_required";
  if (/permission|PERMISSION_DENIED|insufficient/i.test(message)) return "permission_denied";
  if (/timed out/i.test(message)) return "connection_timeout";
  if (/Could not load the default credentials|ENOENT|invalid_grant/i.test(message)) return "google_signin_required";
  return "connection_or_configuration_error";
}
async function check(operation, acceptMissingUser = false) {
  try { await withTimeout(operation(), 20000); return { ok: true }; }
  catch (error) {
    if (acceptMissingUser && error.code === "auth/user-not-found") return { ok: true };
    return { ok: false, reason: failure(error) };
  }
}
try {
  const projects = firebaseProjects(loadGatewayConfig(process.env));
  const results = await Promise.all(projects.map(async project => {
    const [firestore, authentication] = await Promise.all([
      check(() => project.db.collection("whatsappQueue").limit(1).get()),
      // A deliberately absent UID tests lookup permission without accessing a
      // real customer's account or modifying Firebase Authentication.
      check(() => project.auth.getUser("__whatsapp_gateway_permission_probe__"), true)
    ]);
    return { project: project.projectId, firestore, authentication };
  }));
  for (const result of results) console.log(JSON.stringify(result));
  const ready = results.every(r => r.firestore.ok && r.authentication.ok);
  console.log(ready ? "All configured projects passed the read-only gateway access check." : "Gateway access needs attention; no receipts or account data were changed.");
  process.exit(ready ? 0 : 1);
} catch {
  console.error("Gateway configuration or Google sign-in is incomplete. Check the private .env and ADC setup.");
  process.exit(1);
}
