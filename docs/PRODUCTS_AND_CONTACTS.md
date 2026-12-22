# Customer contact numbers and POS prices

## Customer contact numbers

The POS customer form and the admin customer/loan forms accept an optional second phone number. Both numbers are saved with customers and new receipts, shown on receipt and loan printouts, and searchable in the customer, loan, and receipt lists. Borrowed-loan lenders also support a second number.

## Receipt sharing

Choose either saved number or enter a recipient in the share sheet. **Send on WhatsApp** opens that contact with the receipt text. **Send receipt by SMS** opens the phone's messaging application with the same text. The user sends the message in that application. The app cannot reliably detect WhatsApp registration or automatically switch from a WhatsApp tab to SMS.

Image/PDF attachments remain available through **Other apps** or **Save to device**. WhatsApp contact links carry text, not local file attachments. Actual WhatsApp and SMS handoff depends on the apps available on the device.

## POS product prices

Choose **Edit prices** beside a product to update all three selling tiers for each packaging unit. **Include out-of-stock products** exposes items with no inventory so their prices can be configured. Adding an out-of-stock item to a bill stays disabled. Price changes refresh the current cart and future bills; saved receipts retain their original amounts. Purchase costs and stock quantities are not changed by the price editor.

## Validation

```sh
node --test tests/*.mjs
npm run build
```
