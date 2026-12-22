# Run WhatsApp receipts on each shop's laptop

Keep both websites on Vercel. Run Sufyan's gateway on Sufyan's laptop and Zahid's gateway on Zahid's laptop. Each gateway watches only its own Firebase project and keeps its own WhatsApp profile. Open pairing controls in Chrome on the laptop running that shop's gateway. No public gateway domain, tunnel or port forwarding is needed for this arrangement.

The laptop must stay powered on, awake and connected to the Internet while receipts are being sent. The WhatsApp transport is an unofficial client and cannot guarantee uninterrupted compatibility or account availability; see the main WhatsApp guide.

1. Install prerequisites on each laptop.

   Install a supported Node.js LTS release, version 22.12 or newer, from https://nodejs.org/en/download and Google Chrome from https://www.google.com/chrome/. Open a new Terminal or PowerShell window and check:

   ```sh
   node --version
   npm --version
   ```

2. Copy the correct project's current code.

   Sufyan's laptop needs the contents of `sufyangrocerysystem`; Zahid's needs `groceryshop`. Include `package.json`, `whatsapp-gateway/`, and `functions/whatsapp/` with its shared helpers and fonts. Use the current changes, not an older checkout.

   Do not copy the developer workstation's `.env` files, `node_modules/`, `whatsapp-gateway/data/` or WhatsApp profiles. Transfer any required private Firebase key separately and privately to its own shop's laptop. Keep it outside frontend files and Git.

3. Install gateway dependencies from the project root.

   Open Terminal/PowerShell in the copied project folder, the one containing the root `package.json`, and run:

   ```sh
   npm ci --prefix functions/whatsapp --ignore-scripts
   npm ci --prefix whatsapp-gateway --ignore-scripts
   ```

   No local frontend build is needed; the website stays on Vercel.

4. Create the private gateway configuration.

   In `whatsapp-gateway/`, copy `.env.example` to a file named exactly `.env`, not `.env.txt`. Replace its contents with the following common settings, then append the settings for that shop from step 5:

   ```dotenv
   WHATSAPP_HOST=127.0.0.1
   WHATSAPP_PORT=8787
   WHATSAPP_ALLOWED_ORIGINS=https://REPLACE-WITH-THIS-SHOPS-ACTUAL-SITE
   WHATSAPP_DATA_DIR=./data
   WHATSAPP_CHROME_NO_SANDBOX=false
   WHATSAPP_SEND_INTERVAL_MS=5000
   WHATSAPP_MAX_QUEUE_AGE_HOURS=24
   ```

   Replace the origin placeholder with the shop's exact Vercel or custom-domain address, such as the origin shown in its browser address bar. Include `https://`; exclude a trailing slash and paths such as `/admin`. If you use multiple domains for that shop, list the exact origins separated by commas.

   Leave `WHATSAPP_PUBLIC_URL` unset for this local arrangement. Chrome is normally detected automatically. If detection fails, set `WHATSAPP_CHROME_PATH` to its installed executable. A common Windows value is `C:/Program Files/Google/Chrome/Application/chrome.exe`; use the actual location on that laptop.

5. Configure only the intended Firebase project.

   **Sufyan laptop:** save Sufyan's Admin SDK key privately as `whatsapp-gateway/secrets/sufyan.json`. Append:

   ```dotenv
   WHATSAPP_FIREBASE_PROJECTS=sufyan-project-95d7c
   WHATSAPP_CREDENTIAL_FILES={"sufyan-project-95d7c":"./secrets/sufyan.json"}
   WHATSAPP_USE_ADC=false
   ```

   **Zahid laptop:** service-account key creation is restricted, so use the existing keyless method. Append:

   ```dotenv
   WHATSAPP_FIREBASE_PROJECTS=grocery-pos-system
   WHATSAPP_CREDENTIAL_FILES={}
   WHATSAPP_USE_ADC=true
   ```

   Install Google Cloud CLI using https://docs.cloud.google.com/sdk/docs/install, then run on Zahid's laptop:

   ```sh
   gcloud auth application-default login --impersonate-service-account=firebase-adminsdk-fbsvc@grocery-pos-system.iam.gserviceaccount.com --project=grocery-pos-system
   ```

   Complete the browser sign-in using an authorized Google account. That account needs Service Account Token Creator on this service account; being a shop-app admin alone is insufficient. The service account also needs its existing Firestore/Auth access. If Google reports permission denied, those IAM permissions must be granted by the relevant Google Cloud administrator.

   Leave `GOOGLE_APPLICATION_CREDENTIALS` unset to use the ADC location created by this login. Do not reuse the absolute path from the developer's Mac, copy the developer's ADC login, or use an OAuth `client_secret_...json` as an Admin SDK key.

6. Check access and start the gateway.

   From that shop's project root:

   ```sh
   npm run whatsapp:check
   npm run whatsapp:gateway
   ```

   The check should show the intended project only, with `firestore.ok` and `authentication.ok` both true. Proceed only when it passes.

   Keep the gateway terminal open. In Chrome on the same laptop, open `http://127.0.0.1:8787/health`. It should display `{"ok":true}`. This verifies the HTTP listener; actual Firebase readiness and WhatsApp pairing are separate checks.

7. Point each production website to its own laptop's gateway.

   In each corresponding Vercel project, open **Settings → Environment Variables**, select **Production**, and set:

   ```dotenv
   VITE_WHATSAPP_GATEWAY_URL=http://127.0.0.1:8787
   ```

   Redeploy both websites after saving. This URL is public configuration, not a credential. Do not put the Firebase private key or Google ADC credentials into any `VITE_` variable.

   The same URL works in both projects because it means "the laptop currently running this browser." It does not point to the developer's Mac. The laptop's gateway accepts only its configured project and exact frontend origins.

8. Pair each shop using its own account.

   On the shop's gateway laptop, open its production website in current Chrome and sign in as that shop's admin. If Chrome asks for local-network access, allow it for that website. Open **Settings → WhatsApp receipts → Connect / refresh QR**.

   On that shop's WhatsApp phone, open **Settings → Linked devices → Link a device**, then scan its QR. Settings should show that shop's actual linked number and connected status. Repeat independently for the other laptop and account.

9. Verify a real receipt and correction.

   Use a consenting customer number you control. Save one bill with WhatsApp receipt permission, verify its PDF arrives, then edit the bill and verify the updated PDF arrives. Printing or previewing again must not request another message. Check both shops independently; no live customer-send test was performed during the developer setup.

10. Keep the gateway available during shop hours.

    Keep the laptop plugged in, prevent sleep during sending, and leave the gateway running. To stop normally, press Ctrl+C in its terminal. Start `npm run whatsapp:gateway` again when required; the saved project-specific WhatsApp profile normally reconnects without another scan, unless WhatsApp has invalidated it. Closing the laptop lid may suspend sending.

    For automatic startup, use Windows Task Scheduler or macOS launchd with the laptop owner's account. Run the installed Node executable with arguments `--env-file-if-exists=.env server.js` and working directory set to that laptop's `whatsapp-gateway` folder. Automatic-start configuration depends on the installed Node path and operating system; first complete the manual check above.

If Settings says "Connection service unavailable", check the local health URL, whether the terminal is still running, the exact allowed origin, Chrome's local-network permission, and whether Vercel was rebuilt with the correct gateway URL. An access-denied error instead requires checking the Firebase project and admin login.

Pairing/status controls at `127.0.0.1` are accessible only from that gateway laptop. Bills saved on another device still enter the same project's Firebase queue and can be sent by the shop laptop while it is running and connected. With the default configuration, receipts waiting more than 24 hours expire when processing resumes.

References: [Chrome local-network permission](https://developer.chrome.com/blog/local-network-access), [Vite build-time environment variables](https://vite.dev/guide/env-and-mode), [Google Cloud CLI installation](https://docs.cloud.google.com/sdk/docs/install), [local ADC impersonation](https://docs.cloud.google.com/docs/authentication/set-up-adc-local-dev-environment#service_account_impersonation).
