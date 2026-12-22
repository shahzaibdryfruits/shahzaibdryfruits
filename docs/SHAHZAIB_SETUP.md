# Shahzaib Dry Fruits setup

This is the complete Zahid Shop application, imported from `devClaude` at commit `229857d`, with Shahzaib branding and a separate Firebase connection. No customers, products, bills, private account keys or WhatsApp login sessions are copied.

## Firebase project

- Project: **Shahzaib Dry Fruits POS**
- Project ID: `shahzaib-dry-fruits-pos`
- Owner account: `shahzaibdryfruits@gmail.com`
- Web app ID: `1:469952698259:web:b457dff6b829cc85a9ba66`
- Billing: Spark (no-cost plan)
- Firestore: `(default)`, Standard edition, Mumbai (`asia-south1`), created in production mode
- Authentication: Email/Password enabled

The source defaults and `.env.example` contain this project's public Firebase Web configuration. `.env.local` is ignored, and environment variables can override these public defaults. The application never falls back to Zahid or Sufyan.

## Frontend

1. The Shahzaib Firebase project and Web app above are already registered.
2. Copy `.env.example` to `.env.local`; fill the `VITE_FIREBASE_*` values from that Web app. Never use another shop's project configuration.
3. Install Node 22.12 or later, then run `npm ci` and `npm run dev`.
4. `npm test` checks billing/finance helpers. `npm run build` creates the `dist` website.
5. Email/Password sign-in is already enabled. Create the first owner's account in Firebase Authentication, then create `admins/<AUTH_UID>` in Firestore with `name`, `email`, `role: "admin"` and `status: "active"`. The application does not grant admin rights to an arbitrary new sign-in.
6. Apply `firestore.rules` to the Shahzaib database. These rules allow active staff access and keep admin assignment outside the app.
7. Sign in and set the shop address, phone, receipt header and footer in Settings.

For Vercel, import this repository, use the Vite preset, and set the same `VITE_FIREBASE_*` environment variables. The included `vercel.json` handles SPA routing and service-worker cache headers. Add the actual site domain in Firebase Authentication's authorized domains. Frontend Firebase config identifies the Web app; private Admin SDK credentials belong only on the server.

## WhatsApp gateway

Copy `whatsapp-gateway/.env.example` to `whatsapp-gateway/.env`. Set `WHATSAPP_FIREBASE_PROJECTS` to **only Shahzaib's project ID**, and map that same ID to `./secrets/shahzaib.json` in `WHATSAPP_CREDENTIAL_FILES`. Keep the Admin SDK key private and local. Alternatively use `.env.adc.example` with an IAM identity authorized for Shahzaib. The gateway refuses to start without an explicit project; it cannot silently watch Zahid or Sufyan.

Run `npm --prefix whatsapp-gateway ci` with `PUPPETEER_SKIP_DOWNLOAD=true` when using installed Chrome. Run `npm --prefix functions/whatsapp ci` for the shared PDF/Firestore helpers. Then use `npm run whatsapp:check`, `npm run whatsapp:gateway`, and pair Shahzaib's WhatsApp account from Settings. Do not copy another shop's gateway `.env`, keys or browser profile.

The retained Cloud API worker is optional. Keep it disabled unless choosing that transport and configuring its server-side secrets and approved template. A standalone shop leaves `WHATSAPP_PEER_WEBHOOK_URL` empty.

## Backups

The complete backup/restore/purge script is in `apps-script/`. Create a new Google Sheet for Shahzaib, install those files in Apps Script, and set script property `FIREBASE_PROJECT_ID` to Shahzaib's project ID. Authorize access to that project before installing triggers. Leave the other shops' sheets and triggers unchanged.

## Validation

- `npm test`
- `npm run test:whatsapp`
- `npm run test:whatsapp:qr`
- `npm run build`
