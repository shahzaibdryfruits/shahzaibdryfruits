import test from "node:test";
import assert from "node:assert/strict";
import { callLink, whatsappNumber, whatsappLink, smsLink } from "../src/app/utils/contactLinks.js";
import { receiptText } from "../src/app/utils/receiptText.js";
import { PRODUCT_PRICE_FIELDS, validateProductPrices } from "../src/app/utils/productPrices.js";

test("Pakistani and international contact numbers normalize without corrupting country codes", () => {
  for (const phone of ["0300 1234567", "+92 300 1234567", "923001234567", "3001234567", "00923001234567"]) {
    assert.equal(whatsappNumber(phone), "923001234567");
  }
  assert.equal(whatsappNumber("+44 7700 900123"), "447700900123");
  assert.equal(whatsappNumber("0044 7700 900123"), "447700900123");
  for (const phone of ["", "abc", "123", "000", "+1234567890123456"]) assert.equal(whatsappNumber(phone), "");
});

test("WhatsApp attachment fallback opens the chosen contact without receipt text", () => {
  const link = new URL(whatsappLink("03001234567"));
  assert.equal(link.hostname, "wa.me");
  assert.equal(link.pathname, "/923001234567");
  assert.equal(link.search, "");
});

test("call links preserve Pakistani and international numbers, and invalid numbers have no link", () => {
  assert.equal(callLink("0300 1234567"), "tel:+923001234567");
  assert.equal(callLink("+44 7700 900123"), "tel:+447700900123");
  assert.equal(callLink("invalid"), "");
  assert.equal(whatsappLink("invalid", "Receipt"), "");
});

test("SMS carries the same receipt text on Android and iOS", () => {
  const message = "رسید\nPKR 500";
  assert.equal(smsLink("03001234567", message, "Android"), `sms:+923001234567?body=${encodeURIComponent(message)}`);
  assert.equal(smsLink("03001234567", message, "iPhone"), `sms:+923001234567&body=${encodeURIComponent(message)}`);
  assert.equal(smsLink("", message), "");
});

test("receipt messages include items, charges, old balance, payments, credit and remaining loan", () => {
  const text = receiptText({
    storeInfo: { name: "Shop" },
    receipt: { billNumber: 123, date: "2026-10-26", customerName: "Ali", items: [{ name: "Rice", qty: 2, unit: "Kg", price: 100 }], subtotal: 200, discount: 10, tax: 5, expenses: [{ label: "Delivery", amount: 20 }], previousBalance: 100, total: 315, paid: 200, borrowDeduction: 10, remaining: 105 }
  });
  for (const part of ["Bill No #123", "Customer: Ali", "Rice — 2 Kg × PKR 100 = PKR 200", "Subtotal: PKR 200", "Discount: -PKR 10", "Tax: PKR 5", "Delivery: PKR 20", "Previous Loan: PKR 100", "Grand Total: PKR 315", "Paid: PKR 200", "Paid from store credit: PKR 10", "Remaining: PKR 105"]) assert.ok(text.includes(part), part);
});

test("receipt messages preserve weighed line totals and legacy expenses", () => {
  const text = receiptText({ storeInfo: { name: "Shop" }, receipt: { id: "abc", date: "2026-10-26", items: [{ name: "Rice", qty: 0.25, measureLabel: "250 g", price: 400 }], expense: 20, expenseLabel: "Transport", total: 120, paid: 130, change: 10, remaining: 0 } });
  assert.ok(text.includes("Rice — 250 g × PKR 400 = PKR 100"));
  assert.ok(text.includes("Transport: PKR 20"));
  assert.ok(text.includes("Change: PKR 10"));
});

test("all six product rates accept zero and decimals without unrelated field updates", () => {
  const input = Object.fromEntries(PRODUCT_PRICE_FIELDS.map((field, index) => [field, String(index * 12.5)]));
  const result = validateProductPrices({ ...input, stock: 999, purchases: [1] });
  assert.deepEqual(Object.keys(result), PRODUCT_PRICE_FIELDS);
  assert.equal(result.standardPrice, 0);
  assert.equal(result.premiumPrice, 12.5);
});

test("invalid rate values cannot silently turn into zero", () => {
  const valid = Object.fromEntries(PRODUCT_PRICE_FIELDS.map((field) => [field, "100"]));
  for (const invalid of ["", " ", undefined, null, "-1", "abc", "Infinity", NaN]) {
    assert.throws(() => validateProductPrices({ ...valid, goldCottonPrice: invalid }));
  }
});

