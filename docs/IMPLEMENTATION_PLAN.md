# Smart Grocery POS — Implementation Plan (8 Features)

> Status: planning. Build order agreed: **F2+F3 Returns first**, then the rest.
> Stack: React 18 + Vite + Firebase Firestore + Tailwind 4 + i18next.

## Architecture facts that constrain every feature

1. **All data + mutations live in [`src/app/context/AppContext.jsx`](../src/app/context/AppContext.jsx).**
   Firestore `onSnapshot` listeners populate state (`products`, `customers`, `receipts`,
   `stockHistory`, `locations`, `employees`). Screens consume via `useApp()` and call
   mutation functions exposed on the context value.
2. **Dual-mode writes are mandatory.** `db` may be `null` (Firebase not configured /
   offline). Every mutation has an `if (!db) { ...update React state... return }` branch
   followed by the real Firestore `writeBatch`. New mutations MUST do the same or they
   break offline mode and the demo.
3. **Customer loans are embedded, not a collection.** A `customers/{id}` doc holds
   `remainingLoan` (number) and `bills[]` (array of `{ id, date, total, paid, remaining,
   loanDueDate, items }`). There is no `loans` collection. Features 3/4/5 mutate customer docs.
4. **`stockHistory` is the existing audit trail.** Rows: `{ id, productId, productName,
   type, quantity (+/-), date, by, receiptId?, createdAt }`. `Sale` rows are negative and
   carry `receiptId`. Returns reuse this with `type: "Return"` and positive quantity.
5. **Receipt item shape:** `{ productId, name, qty, price, category }`. No per-item
   return tracking exists yet — F2 adds it.
6. **Receipts are keyed by Firestore auto-id only** (`receipts/{id}`). There is no separate
   human "bill number" today. Search-by-bill-number (F2) and previous-bill (F6) need a
   decision: treat `id` as the bill number, or add a sequential `billNumber`.
7. **i18n is already initialized** ([`src/i18n/i18n.js`](../src/i18n/i18n.js)) with `en`/`ur`
   namespaces; `dir`/`lang` toggled in AppContext (line ~250); Noto Nastaliq font imported in
   [`ReceiptModal.jsx`](../src/app/components/employee/ReceiptModal.jsx). F8 fills gaps, not infra.
8. **Known bug to fix in F2:** [`Receipts.jsx:9`](../src/app/components/employee/Receipts.jsx)
   uses `language` without destructuring it from `useApp()` → ReferenceError; `ReceiptModal`
   is also rendered without `isRTL`. Fix while we touch that file.

---

## F2 + F3 — Returns / Receipt Editing + Loan Adjustment  *(BUILD FIRST)*

### Goal
Find a receipt, return whole/partial items, sync inventory back up, and — if the original
sale left a loan — reduce the customer's `remainingLoan` by the returned amount. Full audit.

### Data model
- **New collection `returns/{id}`** (one doc per return event):
  ```
  {
    id, receiptId, billNumber, customerId, customerName,
    items: [{ productId, name, qty, price, category, lineRefund }],
    refundTotal,            // sum of returned line amounts
    loanAdjustment,         // amount deducted from customer remainingLoan (<= refundTotal)
    cashRefund,             // refundTotal - loanAdjustment
    previousLoan, newLoan,  // snapshot for the audit/transaction record (F3)
    date, createdAt, by     // operator (currentActor())
  }
  ```
- **Receipt doc gains** `returnedItems` map keyed by `productId|category` →
  cumulative returned qty, plus `returnTotal` and `status` (`active` | `partially_returned`
  | `fully_returned`). Prevents returning more than was bought across multiple return events.
- **`stockHistory`** gets a `Return` row per product (positive qty, `receiptId` set).
- **`customers/{id}`** `remainingLoan` reduced by `loanAdjustment`; a synthetic entry pushed
  to `bills[]` (`type: "Return"`, negative total) so it shows in loan/payment history (F4/F6).

### AppContext: new mutation `processReturn(receiptId, returnLines, options)`
Mirrors `processSale` inverted. Single `writeBatch`:
1. Validate each return line: `qty > 0` and `qty <= bought - alreadyReturned`.
2. Compute `refundTotal = Σ price*qty`.
3. `loanAdjustment = min(refundTotal, customer.remainingLoan)` when the receipt left a loan
   and the customer matches; configurable via `options.applyToLoan` (default true). Remainder
   is `cashRefund`.
4. `batch.update(products/{id}, { stock: increment(+qty) })` per line.
5. `batch.set(stockHistory/{newId}, { type: "Return", quantity:+qty, receiptId, by })` per line.
6. `batch.update(receipts/{receiptId}, { returnedItems, returnTotal, status })`.
7. If `loanAdjustment > 0`: `batch.set(customers/{id}, { remainingLoan: newLoan, bills:[returnBill,...] }, {merge:true})`.
8. `batch.set(returns/{newId}, returnDoc)`.
9. Provide the `if (!db)` local-state mirror.
   Add a `returns` onSnapshot listener + `returns` state (for return-history UI).

### UI
- **New screen `ReturnsManager.jsx`** under `/employee/returns` (and surface in admin too if
  desired). Sections:
  - **Search bar**: by Receipt ID / Bill number / Customer name / Phone. Filter the existing
    `receipts` array client-side (already fully loaded in context) — no new query needed.
  - **Receipt detail panel**: lists items with `bought`, `alreadyReturned`, and an editable
    "return qty" stepper per line; "Full return" button sets all to max; live refund total.
  - **Loan adjustment notice (F3)**: if receipt customer has `remainingLoan > 0`, show
    "PKR {refund} will be deducted from loan (PKR {old} → PKR {new})" with a toggle to pay
    cash instead.
  - Confirm → `processReturn` → toast → modal showing refund + new loan + a printable
    return slip (reuse ReceiptModal styling).
- Add nav item + route. Add `returns` namespace to en/ur locale files.

### F3 transaction record
The `returns/{id}` doc already captures `refundTotal`, `previousLoan`, `newLoan`, `date`,
`by`. Surface it in the customer's loan history (Loans view modal) and return history list.

### Edge cases
- Returning more than bought (across events) — blocked by `returnedItems` ledger.
- Walk-in / no customer → cash refund only, no loan path.
- Deleted product → still restock by `productId` if the product doc exists; else log history
  only and warn.
- Receipt already `fully_returned` → disable returns.

### Test checklist
Buy 1 (stock 20→19) → return 1 (→20); partial return; loan receipt refund reduces
`remainingLoan` (5000 −800 → 4200); over-return blocked; offline `!db` path mirrors state.

---

## F1 — Product Unit Enhancement

- **Schema:** `products` already has `unit`. Add `unitValue` (number) — the conversion/base
  quantity (e.g. Kg→1, grams→500). Extend `productFromDoc`, `addProduct`, `updateProduct`
  in AppContext (clean + persist; default `unitValue: 1`).
- **Units list:** `Kg, Gram, Liter, Milliliter, Piece, Pack, Dozen` (constant array, i18n
  labels via `products` namespace, optional per F8).
- **Dynamic field:** in [`Products.jsx`](../src/app/components/admin/Products.jsx) form, when a
  unit is selected show a contextual numeric input (label varies: "grams / weight" for Kg,
  "milliliters / volume" for Liter, "quantity" for Piece/Pack/Dozen). Decimal allowed for
  weight/volume; integer for Piece/Dozen.
- **Validation:** `unitValue > 0`, decimal vs integer per unit type.
- Low risk, self-contained, no cross-feature coupling. Good warm-up but sequenced after F2/F3.

---

## F4 — Direct Loan Payment

- **New screen `LoanPayments.jsx`** (or extend [`Loans.jsx`](../src/app/components/admin/Loans.jsx)).
  Search customer by name/phone/id (filter `customers`). Show total loan, payment history
  (`bills[]` + return adjustments), unpaid balance.
- **AppContext `recordLoanPayment(customerId, { amount, method, notes, date })`:**
  `newRemaining = max(0, remainingLoan - amount)`; push `bills[]` entry
  `{ type:"Payment", paid:amount, ... }`; update `totalPaid`. Dual-mode write.
- Ledger row (reuse `bills[]`/return doc convention). History must merge bill-loans, direct
  payments, and return adjustments — all already live in `bills[]` once F2/F3 push entries.
- Depends on F2/F3's `bills[]` entry convention being settled first.

---

## F5 — Borrowed Money From Customer  *(Critical)*

- A borrowed-from-customer record must tie to a **customer** doc (so it appears in customer/
  billing/loan search). Reuse `customers/{id}` with a new field `borrowedBalance` (money the
  store owes this customer). NOTE: the existing `borrowedLoans` collection +
  [`borrowedLoanService.js`](../src/app/services/borrowedLoanService.js) models borrowing from a
  *lender* (not necessarily a customer) — decide whether to migrate that or keep separate.
  Recommendation: add `borrowedBalance` on the customer doc for the billing-integration path.
- **Record:** `{ customer, borrowedAmount, date, notes }` → increments
  `customers/{id}.borrowedBalance` + a `borrowTransactions[]`/ledger entry.
- **Billing integration (the important part):** in `processSale`, after computing the bill,
  if `existingCustomer.borrowedBalance > 0`, surface a prompt
  *"Customer has borrowed balance of {X}. Deduct bill from borrowed balance?"* If yes:
  `deducted = min(bill, borrowedBalance)`; `newBorrowed = borrowedBalance - deducted`;
  record `{ billAmount, deducted, remainingBorrowed }`; reduce amount due accordingly.
- Touches the POS checkout flow → coordinate with F7.

---

## F6 — Bill Printing Enhancement

- Work in [`ReceiptModal.jsx`](../src/app/components/employee/ReceiptModal.jsx) `ReceiptBody`.
- **Previous bill summary:** look up the customer's prior bill from `customer.bills[1]`
  (current is `bills[0]`); render bill number/amount/date **only if it exists** (conditional —
  no empty section).
- **Loan info block:** previous loan / current loan / remaining — conditionally rendered only
  when any loan value > 0 (the existing `remaining`/`previousBalance` rows already do this;
  extend to a labeled block).
- Pure presentational; needs receipt to carry `previousBill` + loan snapshot (add in
  `buildReceiptRecord` / `processSale` output). Depends on F2's receipt shape touch-ups.

---

## F7 — POS Billing UX Upgrade

- Redesign [`POSBilling.jsx`](../src/app/components/employee/POSBilling.jsx) (1070 lines) into a
  3-column layout: **left** = product search + barcode + category filter; **center** = cart;
  **right** = customer panel + totals + loan/borrowed status; **top bar** = receipt #, cashier,
  datetime; **bottom** = checkout actions.
- Features: fast search, barcode input focus, keyboard shortcuts, inline qty edit, discount,
  partial payment, loan payment, **return shortcut** (links to F2 screen), borrowed-balance
  banner (F5). Target ≤3 clicks for common actions.
- Must mirror panels under RTL (F8). Largest UI effort; do after F2–F5 so the data hooks
  (returns, loan payment, borrowed balance) already exist to wire in.

---

## F8 — Urdu Localization / i18n + RTL  *(do last / continuous)*

- Infra exists. Work = **coverage**: replace remaining hardcoded English strings across all
  components with `t("namespace:key")`; add keys to every `en/*.json` + `ur/*.json`
  (including new `returns` namespace from F2). The repo already has `create_i18n.cjs` to help
  scaffold keys.
- RTL: `dir="rtl"` toggle already in AppContext; verify POS 3-column mirror (F7), cart,
  totals, customer panel. Receipt already handles `isRTL`.
- Font: Noto Nastaliq already imported for receipt; apply app-wide for `ur`.
- Numerals: **keep English digits** for prices/qty (recommended for POS) — single decision,
  applied consistently.
- Dynamic strings use i18next interpolation: `t("borrowPrompt", { amount })`.
- Best done continuously: as each feature (F1–F7) adds UI, add its keys then — cheaper than a
  big retrofit at the end. Final F8 pass = audit for leftover English + RTL QA.

---

## Suggested build sequence
1. **F2 + F3** (returns + loan adjustment) — establishes `returns` collection, `bills[]`
   return-entry convention, audit pattern. ← start here
2. **F4** (direct loan payment) — reuses `bills[]` convention.
3. **F5** (borrowed balance + billing deduction) — critical, touches checkout.
4. **F1** (product units) — independent, can slot anywhere.
5. **F6** (bill printing) — needs receipt shape from F2/F5.
6. **F7** (POS redesign) — wires in all the new data hooks.
7. **F8** (i18n/RTL audit) — continuous during 1–6, final pass here.

## Decisions (locked 2026-06-20)
- **Bill number** (F2/F6): **Add a sequential `billNumber`** via a `counters/store` doc
  (`lastBillNumber`), allocated atomically per sale. Receipts/returns search and print by it.
- **Returns location** (F2): **Both** employee and admin — route under `/employee/returns`
  and `/admin/returns`, same `ReturnsManager` component.
- **Cash vs loan refund** (F3): **Always ask, no default.** When a loan exists the operator
  must explicitly choose loan-deduction vs cash refund each time (no preselected option).

## Open decisions (still need your call later)
- **F5 modeling**: extend `customers` with `borrowedBalance` (recommended) vs. reuse the
  existing `borrowedLoans` collection.
