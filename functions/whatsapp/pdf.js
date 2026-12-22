import { readFileSync } from "node:fs";
import { jsPDF } from "jspdf";

const arabicFont = readFileSync(new URL("./fonts/NotoSansArabic-Regular.ttf", import.meta.url)).toString("base64");
const money = value => (Number(value) || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 });

// A server-rendered receipt needs no browser session, public file URL or
// storage bucket. Only customer-facing fields are rendered; purchase costs,
// profit figures, audit notes and credentials never enter this document.
export function receiptPdf(receipt, settings = {}, action = "created") {
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  pdf.addFileToVFS("NotoSansArabic.ttf", arabicFont);
  pdf.addFont("NotoSansArabic.ttf", "NotoArabic", "normal");
  const store = settings.storeInfo || {};
  const printer = settings.printerSettings || {};
  let y = 18;
  const pageBottom = 275;
  const bill = String(receipt.billNumber ?? receipt.id ?? "");
  function ensure(height) {
    if (y + height <= pageBottom) return;
    pdf.addPage();
    y = 18;
    text(`Bill #${bill} (continued)`, 14, y, 180, 10);
    y += 9;
  }
  function text(value, x, at, width = 180, size = 10, align = "left") {
    const raw = String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
    const rtl = /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufeff]/.test(raw);
    pdf.setFont(rtl ? "NotoArabic" : "helvetica", "normal");
    pdf.setFontSize(size);
    pdf.setR2L(rtl);
    const lines = pdf.splitTextToSize(raw, width);
    pdf.text(lines, align === "right" ? x + width : x, at, { align });
    pdf.setR2L(false);
    return Math.max(6, lines.length * size * 0.5);
  }
  function paragraph(value, size = 10) {
    if (!value) return;
    pdf.setFont(/[\u0600-\u06ff]/.test(String(value)) ? "NotoArabic" : "helvetica", "normal");
    pdf.setFontSize(size);
    // Render line by line so very long addresses and names still paginate.
    const lines = pdf.splitTextToSize(String(value), 180);
    for (const line of lines) {
      ensure(size * 0.6);
      y += text(line, 14, y, 180, size);
    }
  }
  function pair(label, amount) {
    ensure(8);
    const height = text(label, 14, y, 125);
    text(`PKR ${money(amount)}`, 145, y, 49, 10, "right");
    y += height + 1;
  }
  function rule() {
    ensure(5);
    pdf.setDrawColor(180);
    pdf.line(14, y - 2, 194, y - 2);
    y += 4;
  }
  paragraph(store.name || "Shop", 18);
  paragraph(store.address);
  paragraph(store.phone ? `Tel: ${store.phone}` : "");
  paragraph(printer.header);
  rule();
  paragraph(`${action === "updated" ? "UPDATED RECEIPT" : "SALES RECEIPT"} - Bill #${bill}`, 12);
  paragraph(`Date: ${receipt.date || ""}`);
  if (action === "updated" && receipt.editedAt) {
    const edited = new Date(receipt.editedAt);
    if (!Number.isNaN(edited.getTime())) paragraph(`Corrected: ${edited.toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} PKT`);
  }
  paragraph(receipt.customerName || "Walk-in Customer", 12);
  paragraph([receipt.customerPhone, receipt.customerPhone2].filter(Boolean).join(" / "));
  paragraph(receipt.customerLocation);
  rule();
  for (const [index, item] of (receipt.items || []).entries()) {
    paragraph(`${index + 1}. ${item.name || "Item"}`, 11);
    const size = Number(item.unitValue) > 0 && item.baseUnit ? ` (${item.unitValue} ${item.baseUnit})` : "";
    paragraph(item.measureLabel || `${money(item.qty)} ${item.unitLabel || item.unit || "unit"}${size}`);
    pair(`Rate ${money(item.price)} / unit`, (Number(item.qty) || 0) * (Number(item.price) || 0));
    y += 2;
  }
  rule();
  if (receipt.remainingItems?.length) {
    paragraph("Remaining items / بقایا سامان", 12);
    paragraph("Reference prices only; excluded from bill total");
    for (const item of receipt.remainingItems) {
      paragraph(`${item.name} - ${item.qty} ${item.unit || ""}`);
      if (item.price != null) paragraph(`Reference rate: PKR ${money(item.price)} / ${item.unit || "unit"}`);
    }
    rule();
  }
  pair("Subtotal", (receipt.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.price) || 0), 0));
  if (Number(receipt.discount) > 0) pair("Discount", -Number(receipt.discount));
  if (Number(receipt.tax) > 0) pair("Tax", receipt.tax);
  const expenses = receipt.expenses?.length ? receipt.expenses : Number(receipt.expense) > 0 ? [{ label: receipt.expenseLabel || "Expenses", amount: receipt.expense }] : [];
  for (const expense of expenses) pair(expense.label || "Expenses", expense.amount);
  if (Number(receipt.previousBalance) > 0) pair("Previous loan", receipt.previousBalance);
  rule();
  pair("Grand total", receipt.total);
  pair("Paid", receipt.paid);
  if (Number(receipt.borrowDeduction) > 0) pair("Paid from store credit", receipt.borrowDeduction);
  if (Number(receipt.change) > 0) pair("Change", receipt.change);
  pair("Remaining loan", receipt.remaining);
  if (Number(receipt.borrowDeduction) > 0) pair("Store credit remaining", receipt.borrowedBalanceAfter);
  rule();
  paragraph(printer.footer || "Thank you for shopping!");
  const pages = pdf.getNumberOfPages();
  for (let n = 1; n <= pages; n++) {
    pdf.setPage(n);
    text(`Bill #${bill} - Page ${n} of ${pages}`, 14, 288, 180, 8);
  }
  return Buffer.from(pdf.output("arraybuffer"));
}
