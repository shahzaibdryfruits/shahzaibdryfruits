# Automatic receipts with QR-linked WhatsApp

For separate shop laptops with websites on Vercel, follow [the laptop setup guide](./WHATSAPP_LAPTOP_SETUP.md). This uses a local gateway on each laptop and does not require a public gateway URL.

Each shop connects **its own WhatsApp account by scanning its own QR code** in Admin → Settings → WhatsApp receipts. No sender number is hardcoded for QR sending. New and corrected bills enter that shop’s durable queue and are sent as PDFs from its linked account. No Meta Business Platform registration, Meta token or approved message template is needed for this transport.

This is an **unofficial WhatsApp client**. The implementation protects pairing access and session files, but cannot guarantee against WhatsApp account restrictions, disconnections or future compatibility changes. See the [library maintainer's disclaimer](https://github.com/wwebjs/whatsapp-web.js#disclaimer). Only send customer-agreed receipts; a successful number lookup is not consent.

## What runs where

The React apps remain on their normal hosts, including Vercel. **One** Node.js gateway can run on an always-on shop computer or server and host separate sessions for the two Firebase projects. Each project has its own QR, account number, browser profile, receipt queue and acknowledgement handling. The authenticated project determines which session its admin can view, connect or disconnect. Disconnecting one shop leaves the other connected. Do not start duplicate gateways for the same projects.

Firestore stores the queue and delivery states. The bill and queue entry are committed in the same batch, so closing the browser cannot lose a queued receipt. Private browser/session files, QR images and Firebase keys stay on the gateway machine and are ignored by Git.

Use Node.js **22.12+** and installed Chrome/Chromium. Chrome's sandbox stays enabled by default. The pinned Puppeteer override addresses advisories in the library's older browser dependency; rerun the tests and QR startup check before changing that pin.

## 1. Install the service

Use one checkout as the running gateway, for example Sufyan's. It serves **both** databases with separate WhatsApp sessions; both repositories include the service code for deployment flexibility. For completely separate deployments, set `WHATSAPP_FIREBASE_PROJECTS` to just the intended project in each gateway and give each frontend the corresponding gateway URL.

From `sufyanshop/sufyangrocerysystem`:

```sh
npm ci --prefix functions/whatsapp --ignore-scripts
npm ci --prefix whatsapp-gateway --ignore-scripts
```

`--ignore-scripts` avoids downloading another Chromium. Common Mac/Linux Chrome locations are detected automatically; `WHATSAPP_CHROME_PATH` can override the executable. Shared Firebase/PDF helpers are reused from `functions/whatsapp`, so install that package too.

## 2. Pair each shop independently

With Firebase access configured and the gateway running, sign in as an administrator of the intended shop. Open **Admin → Settings → WhatsApp receipts → Connect / refresh QR**. In **that shop’s WhatsApp account**, open **Settings → Linked devices → Link a device** and scan the QR. Settings then shows the actual linked number. Repeat in the other project using the other shop’s phone.

Admins can connect any valid WhatsApp account they own; the QR flow does not require a phone number to be entered or configured in code. Employees cannot access pairing controls. To switch accounts later, choose **Disconnect this shop**, then connect and scan with the replacement account. Queued receipts for this shop resume from the newly linked account. Existing delivered receipts retain their recorded sender.

### Optional terminal-only pairing, before Firebase setup

For Sufyan, from the checkout hosting the gateway:

```sh
WHATSAPP_PAIR_PROJECT=sufyan-project-95d7c npm run whatsapp:pair
```

For Zahid:

```sh
WHATSAPP_PAIR_PROJECT=grocery-pos-system npm run whatsapp:pair
```

These commands use the same project-specific profiles as Settings. They create private local pages at `whatsapp-gateway/data/PROJECT_ID/pairing.html`. Open the relevant page; its QR image refreshes every three seconds. Pair one project at a time. Stop the gateway before using a terminal pairing command because the gateway holds that project’s profile lock.

Terminal pairing sends **no receipts**. It saves the selected project’s profile and exits. Starting the gateway later restores that project’s session. Stopping the gateway preserves both profiles; **Disconnect this shop** logs out only the selected project’s device.

The previous single shared profile under `data/auth/` is deliberately not restored or assigned to either shop: each admin must explicitly pair their own project. It has been preserved locally rather than copied to either new profile. Each new session lives under `data/PROJECT_ID/auth/`.

## 3. Give the gateway Firebase access

The apps' public Firebase API keys do not grant backend access. Use a permitted cloud IAM identity, or local Firebase Admin SDK service-account keys.

### Current workstation: Sufyan key and Zahid keyless access

The gateway uses Sufyan's private service-account key at `whatsapp-gateway/secrets/sufyan.json` and the existing impersonated ADC login for Zahid. Both projects passed the read-only Firestore and Firebase Authentication access check. No cross-project IAM grant or Zahid private key is needed for this configuration.

The ignored local `whatsapp-gateway/.env` contains:

```text
WHATSAPP_CREDENTIAL_FILES={"sufyan-project-95d7c":"./secrets/sufyan.json"}
WHATSAPP_USE_ADC=true
GOOGLE_APPLICATION_CREDENTIALS=/ABSOLUTE/PATH/TO/whatsapp-gateway/data/gcloud/application_default_credentials.json
```

The explicit key takes precedence for Sufyan; ADC is used for Zahid. Keep the key, ADC file and both project-specific WhatsApp profiles only in the one running gateway checkout. Run `npm run whatsapp:check` from its project root to recheck both projects without changing data or sending messages. Passing this check verifies Firebase access; live queue rules, session restoration and actual receipt delivery require their separate checks below.

The project-specific WhatsApp Firestore rules were compiled, activated and verified on 2026-10-29. Twenty-four simulated access checks passed for each rules source. Both Firebase projects passed the read-only Firestore and Authentication preflight. The earlier shared account connection has been stopped; each shop must now pair its own account. Frontend publication and controlled real-bill creation/edit delivery tests remain separate steps. No test bill or customer message was created during setup. After the separate-session update, the local gateway health check passed and both new project directories were verified private and locked, with no account paired yet. Both builds, both projects’ tests and the mobile English/Urdu QR controls passed; each gateway suite now has 31 tests.

### Keyless option: service-account impersonation

If your organization disables service-account key creation, you can keep that policy in place. Use an existing service account with **Application Default Credentials (ADC)** and service-account impersonation. This obtains short-lived service-account access tokens without creating or downloading a private key. Your IAM permissions and other organization policies still apply.

For a local gateway hosting both projects:

1. Select an existing service account. Its identity needs the gateway's Firestore and Firebase Auth permissions in **both** projects. Project or Workspace administrator status alone is not proof that those permissions are present.
2. Your Google user needs `roles/iam.serviceAccountTokenCreator` on that service account. IAM Service Account Credentials API must be enabled for impersonation.
3. Install Google Cloud CLI, then run the following command using the real service-account email:

```sh
gcloud auth application-default login --impersonate-service-account=SERVICE_ACCOUNT_EMAIL
```

Complete Google's sign-in and consent flow in your browser. This saves local ADC credentials, which should remain private. Do not paste access tokens or the resulting ADC credential file into chat. Copy `whatsapp-gateway/.env.adc.example` to the gateway's `.env`; its key settings are:

```text
WHATSAPP_CREDENTIAL_FILES={}
WHATSAPP_USE_ADC=true
```

For this workstation, keyless sign-in was configured for `firebase-adminsdk-fbsvc@grocery-pos-system.iam.gserviceaccount.com`. Its private ADC file is stored under `whatsapp-gateway/data/gcloud/` and referenced only by the local ignored `.env`. The temporary CLI installation does not change the system PATH. To check permissions without changing data or sending messages, run `npm run whatsapp:check` from the project root. The check reports only project IDs, pass/fail status and sanitized failure categories.

Only when choosing a single impersonated identity for both projects, a `permission_denied` result for Sufyan requires a Sufyan project IAM administrator to grant that shared identity access there. This is unnecessary with the current mixed key/ADC configuration. In [Sufyan IAM](https://console.cloud.google.com/iam-admin/iam?project=sufyan-project-95d7c), use **Grant access** with principal `firebase-adminsdk-fbsvc@grocery-pos-system.iam.gserviceaccount.com` and the two roles **Cloud Datastore User** (`roles/datastore.user`) and **Firebase Authentication Viewer** (`roles/firebaseauth.viewer`). This is a scoped project IAM grant; no key-creation organization policy needs to be disabled. An account lacking Sufyan IAM administration cannot apply this grant just because it is a Workspace or shop-app administrator. Rerun `npm run whatsapp:check` after the approved grant.

No `sufyan.json` or `zahid.json` is required in this mode. The one impersonated identity must be authorized for both databases. If cross-project IAM grants are restricted, that must be resolved through an approved identity/IAM setup; impersonation does not bypass access controls. On a trusted Google Cloud server, an attached service account is another keyless option and avoids storing a local user login.

The `client_secret_...apps.googleusercontent.com.json` file downloaded for an OAuth client is different from a service-account key and different from completed ADC credentials. It is not needed for the impersonation command above. For **direct end-user ADC** with Firebase Authentication, Firebase requires your own **Desktop** OAuth client and explicit project IDs; ordinary gcloud user ADC and a Web OAuth client are not interchangeable substitutes. Prefer impersonation for this gateway.

References: [Google's keyless ADC setup](https://docs.cloud.google.com/docs/authentication/set-up-adc-local-dev-environment#service_account_impersonation), [Firebase's end-user credential restrictions](https://firebase.google.com/docs/admin/setup#testing_with_gcloud_end_user_credentials), [service-account key creation policy](https://docs.cloud.google.com/organization-policy/restrict-service-accounts#disable_service_account_key_creation).

### Optional alternative: private service-account key files

For local keys, open:

- [Sufyan: Service accounts](https://console.firebase.google.com/project/sufyan-project-95d7c/settings/serviceaccounts/adminsdk)
- [Zahid: Service accounts](https://console.firebase.google.com/project/grocery-pos-system/settings/serviceaccounts/adminsdk)

Under **Project settings → Service accounts → Firebase Admin SDK**, choose **Generate new private key**. Save the files privately as:

```text
sufyanshop/sufyangrocerysystem/whatsapp-gateway/secrets/sufyan.json
sufyanshop/sufyangrocerysystem/whatsapp-gateway/secrets/zahid.json
```

Keep their contents out of chat, frontend environment variables and Git. Restrict access:

```sh
chmod 700 whatsapp-gateway/secrets
chmod 600 whatsapp-gateway/secrets/sufyan.json whatsapp-gateway/secrets/zahid.json
```

Copy `whatsapp-gateway/.env.example` to `whatsapp-gateway/.env`; its default paths match those files. The service checks each key's project ID. Add the **exact origins** used by both frontends to `WHATSAPP_ALLOWED_ORIGINS`, comma-separated. Wildcards and insecure public HTTP origins are rejected. The example also supports Application Default Credentials for a cloud IAM identity.

A restricted service identity needs Firestore access to receipts, customer permissions, store settings, admin membership, queue, delivery logs and message index, plus Firebase Auth access to check user revocation. Admin SDK operations use IAM and bypass client rules. See [Firebase server setup](https://firebase.google.com/docs/admin/setup).

## 4. Deploy queue rules before the updated frontend

**Deploy the new Firestore rules first.** The QR frontend writes a queue entry in the bill batch; old rules denying that collection would reject the entire bill save. The new rules allow staff to enqueue only the request matching the bill in that batch. Queue processing, message indexes and delivery updates are server-only.

From each corresponding project root, with a Firebase CLI account allowed to deploy rules:

```sh
firebase deploy --only firestore:rules --project sufyan-project-95d7c
```

Repeat from Zahid's root with `--project grocery-pos-system`. Each repository has project-specific rules: Sufyan retains its staff restrictions, while Zahid preserves its existing non-WhatsApp permissions and excludes the three WhatsApp collections from its broad fallback rule. Do not copy one project's complete rules over the other. The pre-existing public access in Zahid's other collections needs a separate access-control review. No Cloud Functions deployment is required for QR. The retained Cloud API worker ignores QR requests, preventing duplicate sends from the two transports.

## 5. Start the gateway hosting the independent shop sessions

From the selected gateway checkout:

```sh
npm run whatsapp:gateway
```

The default is `http://127.0.0.1:8787`. Keep it running for automatic sending, using an OS service manager or supervised server process for normal operation. Closing its terminal stops it unless supervised.

Open **Admin → Settings → WhatsApp receipts** in each project to view its linked number and status, get its QR or disconnect only its account. Endpoints verify Firebase tokens, revocation and the actual admin document. Employees can bill without access to pairing controls. QR responses are private and uncached.

For a gateway on the same computer, the frontend defaults work. For a hosted gateway, configure this non-secret Vite build variable in both frontends:

```text
VITE_WHATSAPP_GATEWAY_URL=https://your-whatsapp-service.example
```

Use an HTTPS reverse proxy, set its exact origin as `WHATSAPP_PUBLIC_URL` in the gateway, and keep its internal HTTP listener private. Add both frontend origins to CORS. Rebuild frontends after changing Vite variables. Hosted HTTPS sites accessing a local gateway may require the browser's local-network permission. On another device, `127.0.0.1` refers to that device, not the gateway computer.

## Billing and failure behavior

Record **Customer agreed to receive receipts on WhatsApp** after obtaining permission. It is remembered for the exact phone number. The primary number is used; the secondary is used only if the primary is empty. The gateway checks the chosen number on WhatsApp and never falls back to another person/number after a failed lookup.

A saved bill requests one PDF. A correction gets a new request and an **updated receipt**. Printing, preview generation, returns and archiving do not request another message. PDFs include selling prices, quantities, charges, previous loan, payments, store credit, change and remaining loan. They exclude purchase costs, profit and private audit notes. Urdu names use the embedded Noto font; labels are English.

Queues wait while disconnected. By default, bills waiting over **24 hours** expire when processing resumes, avoiding a stale backlog. Pre-submission failures retry up to five times with backoff. Sending is serialized within each shop with a five-second default interval. One disconnected shop does not pause the other shop’s receipts. This modest pace does not guarantee against WhatsApp restrictions.

After submission starts, a timeout is marked **uncertain** and is not blindly retried: WhatsApp may already have accepted the PDF. Check the conversation before intentionally requesting another receipt. Acknowledgements distinguish **accepted**, **sent**, **delivered** and **read**. Mappings persist across restarts; read status depends on the recipient's read receipts.

The gateway rechecks the latest bill and permission before sending. New edits, deletion, returns and permission withdrawal cancel older pending requests when observed before submission. Cancellation after WhatsApp starts sending cannot be guaranteed.

## Security and verification

The browser profile contains powerful account credentials. Its directory is owner-only, and a local lock prevents two processes opening it together. Use a trusted OS account and encrypted disk. Do not copy the profile between repositories. The HTTP API accepts no arbitrary messages, recipients, PDF URLs or browser parameters. It does not log raw tokens, QR data, incoming messages or receipts.

Queue, delivery and message-index documents carry `expiresAt` for optional 90-day TTL cleanup; configure that policy explicitly if desired. The service does not register incoming-message handlers, but the underlying WhatsApp linked device has account access, which makes profile protection necessary.

```sh
npm test
npm run test:whatsapp
npm run test:whatsapp:qr
npm run build
```

Tests cover separate shop accounts, authenticated project routing, independent disconnect and queue behavior, QR expiry, invalid-account rejection, profile locks, CORS, duplicate requests, edits, consent, number lookup, safe retries, expired queues and ambiguous sends. Receipt preparation detects an account switch and cannot submit through the replacement session. Mock tests do not prove live delivery or deployed permissions. After pairing and Firebase setup, test a real bill, correction, delivery status and reconnection with a consenting number you control in **both shops**. Printing again must not send an extra message; missing-phone/permission bills must still save.

The older fixed-sender Cloud API guide is retained as an optional separate transport; its sender configuration does not control QR sessions. That alternative guide is in [WHATSAPP_CLOUD_API.md](./WHATSAPP_CLOUD_API.md).
