> Alternative transport: the apps now default to the QR-linked gateway. These Cloud API instructions are retained for a future migration; QR receipts are deliberately ignored by the Cloud API worker.

# Automatic WhatsApp receipts

This integration sends a **PDF receipt from 03019866811 (+923019866811)** when a bill is saved or corrected. It uses the official WhatsApp Cloud API and Firebase Cloud Functions. It does not use WhatsApp Web, a logged-in phone, public receipt links, or browser popups.

**Code alone does not activate sending.** The number must be registered with the WhatsApp Business Platform, a receipt template approved, secrets configured, and the worker and webhook deployed to both Firebase projects. The frontend can remain hosted on Vercel. No tokens belong in Vite environment variables or Firestore.

## Customer flow

1. Enter/select the customer and their phone number at checkout.
2. After obtaining their agreement, select **Customer agreed to receive receipts on WhatsApp**. Saved customers remember permission for that exact number. Changing the number requires permission for the new number. The primary number is used; the secondary is used only if the primary is empty. There is no automatic fallback to a different person/number if delivery fails.
3. Save the bill. Sending starts after the write reaches Firestore, independently of printing or generating the preview. The PDF includes the shop's name, items, quantities, selling prices, discounts, extra charges, old loan, paid amount, store-credit deduction, change and remaining loan. Internal purchase costs/profit and edit reasons are excluded. Urdu names use an embedded Noto Sans Arabic font; receipt labels are English.
4. An edited bill gets a new request and a PDF marked **UPDATED RECEIPT**. Its permission is preselected when already recorded, or can be recorded/withdrawn in the edit dialog. Previewing, printing, archiving, restoring or returning a bill does not request another message.
5. The checkout result and receipt preview show preparation, acceptance, sent, delivered, read, failed or unknown status. API acceptance is **not** displayed as delivery. Read status depends on WhatsApp read receipts.

There is no reliable preflight WhatsApp-membership check here. Meta can reject a number or report a delivery failure asynchronously. Error 131026 does not prove a number is absent from WhatsApp: other recipient-side problems can cause it. Missing/invalid contacts or missing permission make no API calls.

## Existing WhatsApp Business app number

The intended sender, **03019866811**, is already used in the WhatsApp Business app. To keep the app while adding API automation, check eligibility for **Coexistence** first. Keep the app account in place during this check. Standard API-only registration and Business-app coexistence are different onboarding paths.

Start with [Meta's official setup](https://developers.facebook.com/products/whatsapp/onboard/direct). Sign in as the business owner and create/select the business portfolio. If the onboarding offers **Connect your existing WhatsApp Business app**, use that path and follow the phone confirmation/QR instructions. Availability depends on the account and onboarding flow; do not assume that a generic Add phone number form enables coexistence.

If this option is unavailable, a provider with Meta's supported Business-app onboarding flow may be needed. For example, [8x8 documents its coexistence signup](https://developer.8x8.com/connect/docs/whatsapp/whatsapp-business-app-coexistence/). This is an example of the flow, not a requirement to purchase 8x8. Before selecting a provider, confirm eligibility for this Pakistan number, pricing, and whether it supplies direct Meta Phone Number ID/token access and signed webhooks. This implementation uses Meta's Graph API; a provider exposing only its own API needs an adapter before it can be connected.

After coexistence onboarding, complete the template, secrets and deployment steps below. Keep SMS verification codes, access tokens and app secrets out of chat.

## Meta setup

Register **+923019866811** in your WhatsApp Business account and connect it to a Meta app with WhatsApp enabled. Follow the onboarding path Meta offers for the number's existing WhatsApp setup; entering the number in this repository cannot register it or choose the sender account.

Obtain:

- Its **Phone Number ID** (a numeric Meta identifier, not the actual phone number).
- A production access token with access to that number and the required WhatsApp messaging/media and phone-information permissions. Use a production system-user token, not a short-lived dashboard test token.
- The Meta app's **App Secret**, for authenticating delivery webhooks.
- A random **webhook verification token** you generate yourself.
- A currently supported Graph API version from Meta's dashboard/documentation.

Create a **Utility** template named `shop_receipt` (or configure a different name):

```text
Header: Document (PDF)
Body: {{1}}: Receipt for bill #{{2}} is attached ({{3}}).
```

The three positional variables are shop name, bill number and `new`/`updated`. Supply representative samples when requesting approval. Match `WHATSAPP_TEMPLATE_LANGUAGE` to the exact approved language code, such as `en` or `en_US`. Do not add extra template buttons/parameters without updating `templatePayload()` too. Both shops can use this template, with their own shop name supplied dynamically.

Business-initiated receipts use the approved template rather than assuming a customer-service window is open. Obtain the customer's permission before enabling receipts. Meta's message charges and Firebase hosting/function costs can apply.

Official references: [WhatsApp onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started), [message templates](https://whatsappbusiness.com/blog/manage-message-templates-whatsapp-business-api/), [messaging policy](https://whatsappbusiness.com/policy/), [pricing](https://whatsappbusiness.com/products/platform-pricing/).

## Configure each Firebase project

Use Node.js 22, the Firebase CLI, and an account allowed to deploy functions and manage secrets. Enable the required billing/APIs for Cloud Functions and confirm the Firestore database region. No cloud resources or messages are created by `npm test` or `npm run build`.

The repository defaults are:

| Shop | Directory | Firebase project |
| --- | --- | --- |
| Sufyan | `sufyanshop/sufyangrocerysystem` | `sufyan-project-95d7c` |
| Zahid | `zahid-shop/groceryshop` | `grocery-pos-system` |

If production overrides `VITE_FIREBASE_PROJECT_ID`, deploy to that project instead. Always specify `--project`; never rely on a CLI's previously selected account/project.

From each project's root:

```sh
npm ci --prefix functions/whatsapp
```

Copy `functions/whatsapp/.env.example` to `functions/whatsapp/.env.<FIREBASE_PROJECT_ID>` and fill in the values. These files are ignored by Git. Start with `WHATSAPP_ENABLED=false` and choose the region nearest the Firestore database **before the first deployment**. Configure the same Phone Number ID and Meta app in both projects.

Store real secrets using the CLI's secure prompt. For Sufyan:

```sh
firebase functions:secrets:set WHATSAPP_ACCESS_TOKEN --project sufyan-project-95d7c
firebase functions:secrets:set WHATSAPP_APP_SECRET --project sufyan-project-95d7c
firebase functions:secrets:set WHATSAPP_WEBHOOK_VERIFY_TOKEN --project sufyan-project-95d7c
```

Repeat all three commands with `--project grocery-pos-system` for Zahid. Never put secret values in command arguments, source files, frontend variables or chat. Both projects must use the same Meta app secret for the shared-sender webhook relay.

Deploy from each shop's root, choosing the corresponding project:

```sh
firebase deploy --only functions:whatsapp,firestore:rules --project sufyan-project-95d7c
```

The `whatsapp` codebase deploys **only** the receipt worker and webhook in `functions/whatsapp`. The unrelated legacy `functions/index.js` password callable is not part of this codebase. Shared contact helpers are copied from the frontend by the predeploy script and included in the function upload.

## One sender, two shops: delivery callbacks

Meta sends delivery callbacks to the app's configured callback URL. Because both shops share a sender, configure the relay so both receive their own statuses:

1. Note each deployment's actual **whatsappWebhook URL**.
2. In Sufyan's server environment, set `WHATSAPP_PEER_WEBHOOK_URL` to **Zahid's** webhook URL. In Zahid's, set it to **Sufyan's**. Use the HTTPS `cloudfunctions.net` or `run.app` URL printed by Firebase.
3. Redeploy both codebases. Configure Meta's callback URL to either shop's webhook, enter the matching verification token, and subscribe the app/WABA to the **messages** webhook field. Registering just a callback URL without subscribing the WABA is insufficient.
4. Callbacks carry the originating Firebase project, receipt and request IDs. The receiving function verifies Meta's HMAC signature, processes only its own project/sender, and forwards the original signed bytes to its peer if needed. The peer verifies the signature again; relays cannot loop.

For a standalone shop the peer value may be empty. With two shops, leaving it empty can leave the other shop's messages at “accepted” even when delivered. There is no browser callback endpoint or public database-write permission.

## Activate and verify

After the template is approved and the number/token/webhooks are ready, set `WHATSAPP_ENABLED=true` in **both server environments** and redeploy their `functions:whatsapp` codebases. Deploy each frontend through its usual Vercel workflow.

Use a phone you control and that has opted in for the initial live check:

1. Save a small bill and confirm the correct shop's PDF arrives from **03019866811** without a share dialog.
2. Correct the bill and confirm the updated PDF contains the corrected quantities/totals.
3. Check that the preview reaches **delivered** rather than just **accepted**; verify both shops' callbacks.
4. Print/generate the same receipt again and confirm no extra WhatsApp message is created.
5. Verify missing-phone and missing-permission bills still save normally and send nothing.

The worker also verifies that the Phone Number ID actually resolves to **+923019866811** before uploading/sending. A token connected to a different sender is rejected.

## Failures and operations

Each bill save has an independent `whatsappRequest.id`, stored atomically with the bill. Delivery state is server-written under `whatsappDeliveries/<receiptId>/requests/<requestId>`. Rules allow staff to read status and prohibit client writes. The job is claimed in a Firestore transaction, so duplicate Firestore events do not resend completed requests. Newer edits, deletion, returns and permission withdrawal cancel an older pending request when observed before submission.

Pre-submission network failures and definitive rate-limit rejections retry automatically, with a maximum of five processing attempts. Credentials/template/recipient rejections are recorded as failures. Once submission has started, a timeout or crash can mean Meta accepted the message despite a lost response. Such jobs are marked **unknown/uncertain** rather than automatically resent. A signed webhook can still resolve their outcome. Check WhatsApp/delivery logs before intentionally issuing another corrected bill to avoid duplicates.

Setting `WHATSAPP_ENABLED=false` and redeploying stops new submissions. Requests processed while disabled are marked `not_configured`; enabling later does not bulk-send historical bills. Deploying the worker also does not replay old receipts that have no new request event. An explicitly saved correction creates a fresh request. These behaviors prevent a surprise mass send during setup.

Delivery jobs have an `expiresAt` field. If retention cleanup is desired, configure a Firestore TTL policy for this collection group after reviewing your retention needs; simply adding the field does not enable deletion. Logs omit tokens, receipt contents, customer phone numbers and raw provider responses. PDFs are uploaded directly to Meta, with no public download URL or new Storage-bucket permissions.

## Local checks

```sh
node functions/whatsapp/sync-shared.mjs
npm test
npm run test:whatsapp
npm run build
```

Tests cover exact-number consent, create/edit requests, legacy/print/return no-ops, provider payloads, sender verification, uploaded PDFs, safe retries, persistent duplicate claims, unknown submission outcomes, withdrawn consent, signed callbacks, callback ordering and routing for both shops. The adapter tests use an in-memory transaction store; live Firestore/IAM, template approval, actual PDF delivery and phone enrollment require the activation check above.

The embedded font is [Noto Sans Arabic](https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf/NotoSansArabic), distributed with its SIL Open Font License in `functions/whatsapp/fonts/OFL.txt`.
