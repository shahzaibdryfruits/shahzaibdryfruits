import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import html2canvas from "html2canvas";
import { nodeToCanvas } from "../utils/domToCanvas.js";
import { jsPDF } from "jspdf";
import { db } from "../firebase.js";
export { receiptText } from "../utils/receiptText.js";

function nonNegativeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}

export function formatReceiptDateTime(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    return { date: String(value || ""), time: "" };
  }
  return {
    date: date.toLocaleDateString("en-PK", { year: "numeric", month: "short", day: "numeric" }),
    time: date.toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
  };
}

export function buildReceiptRecord(saleReceipt, extras = {}) {
  const generatedAt = extras.generatedAt || new Date().toISOString();
  const { date, time } = formatReceiptDateTime(generatedAt);
  const items = Array.isArray(saleReceipt.items) ? saleReceipt.items : [];
  // Derived from the same items the receipt prints as line rows, instead of
  // trusting a separately-stored subtotal field: a bill whose stored subtotal
  // is missing or stale would otherwise print "Subtotal: 0" while every item
  // row above it (computed independently in ReceiptModal) still looks correct.
  const subtotal = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.qty) || 0), 0);

  return {
    ...saleReceipt,
    subtotal,
    discount: nonNegativeNumber(extras.discount ?? saleReceipt.discount),
    tax: nonNegativeNumber(extras.tax ?? saleReceipt.tax),
    previousBalance: nonNegativeNumber(extras.previousBalance ?? saleReceipt.previousBalance),
    total: nonNegativeNumber(saleReceipt.total),
    paid: nonNegativeNumber(saleReceipt.paid),
    remaining: nonNegativeNumber(saleReceipt.remaining),
    change: nonNegativeNumber(saleReceipt.change),
    paymentMethod: extras.paymentMethod || saleReceipt.paymentMethod || "cash",
    generatedAt,
    displayDate: date,
    displayTime: time,
    items
  };
}

export async function saveReceipt(receipt) {
  const payload = {
    id: receipt.id,
    billNumber: receipt.billNumber ?? null,
    date: receipt.date,
    customerName: receipt.customerName,
    customerId: receipt.customerId,
    customerPhone: receipt.customerPhone || "",
    customerPhone2: receipt.customerPhone2 || "",
    customerLocation: receipt.customerLocation || "",
    subtotal: receipt.subtotal,
    discount: receipt.discount || 0,
    tax: receipt.tax || 0,
    expense: receipt.expense || 0,
    expenseLabel: receipt.expenseLabel || "Expenses",
    expenses: Array.isArray(receipt.expenses) ? receipt.expenses : [],
    previousBalance: receipt.previousBalance || 0,
    total: receipt.total,
    paid: receipt.paid,
    remaining: receipt.remaining,
    change: receipt.change,
    items: receipt.items,
    remainingItems: receipt.remainingItems || [],
    returnedItems: receipt.returnedItems || {},
    returnTotal: receipt.returnTotal || 0,
    status: receipt.status || "active",
    borrowDeduction: receipt.borrowDeduction || 0,
    borrowedBalanceAfter: receipt.borrowedBalanceAfter || 0,
    previousBill: receipt.previousBill || null,
    paymentMethod: receipt.paymentMethod || "cash",
    createdBy: receipt.createdBy || "System",
    receiptGenerated: true,
    generatedAt: receipt.generatedAt || new Date().toISOString(),
    receiptGeneratedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  if (!receipt.createdAt) {
    payload.createdAt = serverTimestamp();
  }

  if (!db) {
    return { ...receipt, ...payload };
  }

  await setDoc(doc(db, "receipts", receipt.id), payload, { merge: true });
  return { ...receipt, ...payload };
}

// A 72.1mm printable roll is far narrower than the ~320px on-screen preview,
// so the items table's pixel column widths (Qty/Unit/Price/Total) add up to
// more than the paper and the auto table layout pushes the money columns past
// the paper edge — the Total column printed clipped. On paper the columns are
// therefore laid out by proportion instead, and every cell is allowed to wrap.
export const THERMAL_ITEMS_PRINT_CSS = `
  .receipt-print-live { overflow-wrap: anywhere; word-break: break-word; }
  .receipt-print-live table { max-width: 100%; }
  .receipt-print-live .receipt-items { table-layout: fixed; border-collapse: collapse; border: 1px solid #000; width: 100%; font-size: 11px; }
  .receipt-print-live .receipt-items th,
  .receipt-print-live .receipt-items td { border: 1px solid #000; padding: 3px 2px; white-space: normal; overflow-wrap: anywhere; }
  /* Column headings are single words — let them shrink rather than break, so
     Urdu "تعداد" doesn't split down the middle of the word. */
  .receipt-print-live .receipt-items thead th { white-space: nowrap; font-size: 10px; }
  /* Six column widths are shared with the preview through its colgroup:
     Qty | Unit | Item | Price | Total | No. */
  /* Loan / borrowed account statement: Date | Details | Amount | Balance.
     Same reasoning as the items table above — auto layout on a 72.1mm roll
     pushes the Balance column off the paper. */
  .receipt-print-live .receipt-ledger { table-layout: fixed; width: 100%; font-size: 10px; }
  .receipt-print-live .receipt-ledger th,
  .receipt-print-live .receipt-ledger td { white-space: normal; overflow-wrap: anywhere; }
  .receipt-print-live .receipt-ledger th:nth-child(1),
  .receipt-print-live .receipt-ledger td:nth-child(1) { width: 22%; }
  .receipt-print-live .receipt-ledger th:nth-child(2),
  .receipt-print-live .receipt-ledger td:nth-child(2) { width: 36%; }
  .receipt-print-live .receipt-ledger th:nth-child(3),
  .receipt-print-live .receipt-ledger td:nth-child(3) { width: 21%; }
  .receipt-print-live .receipt-ledger th:nth-child(4),
  .receipt-print-live .receipt-ledger td:nth-child(4) { width: 21%; }
`;

// Inject (once) the global thermal print stylesheet so any element printed via
// printThermal/printReceipt uses the 80mm (72.1mm printable) page with a border.
function ensureThermalPrintStyle() {
  if (document.getElementById("thermal-print-css")) return;
  const style = document.createElement("style");
  style.id = "thermal-print-css";
  style.textContent = `
    @media print {
      @page { size: 80mm auto; margin: 0; }
      html, body { margin: 0 !important; padding: 0 !important; background: #fff; }
      body.printing-receipt > *:not(.receipt-print-live) { display: none !important; }
      body.printing-receipt .receipt-print-live {
        display: block !important;
        width: 72.1mm;
        margin: 0 auto;
        padding: 8px;
        background: #fff;
        color: #000;
        box-sizing: border-box;
        border: 1.5px solid #000;
        border-radius: 4px;
      }
      ${THERMAL_ITEMS_PRINT_CSS}
    }
  `;
  document.head.appendChild(style);
}

/**
 * Print any on-screen element on the 80mm thermal page (same size as the bill).
 * Used for loan / borrowed-loan statements.
 */
export function printThermal(elementId) {
  const target = document.getElementById(elementId);
  if (!target) return;
  ensureThermalPrintStyle();
  const printArea = document.createElement("div");
  printArea.className = "receipt-print-live";
  printArea.dir = document.documentElement.dir || "ltr";
  printArea.innerHTML = target.innerHTML;
  document.body.appendChild(printArea);
  document.body.classList.add("printing-receipt");
  window.print();
  document.body.classList.remove("printing-receipt");
  document.body.removeChild(printArea);
}

export function printReceipt(elementId = "pos-receipt-print-area") {
  const target = document.getElementById(elementId);
  if (!target) return;

  // Render the receipt into a throwaway container appended directly to <body>
  // so the print CSS can hide the whole app (#root) and print ONLY the receipt.
  // This avoids the app being reflowed onto the thermal page.
  const printArea = document.createElement("div");
  printArea.className = "receipt-print-live";
  printArea.innerHTML = target.innerHTML;
  document.body.appendChild(printArea);
  document.body.classList.add("printing-receipt");

  window.print();

  document.body.classList.remove("printing-receipt");
  document.body.removeChild(printArea);
}

// ── Receipt as a file (PDF / image) ─────────────────────────────────────────
// The on-screen preview is the single source of truth for what a bill looks
// like, so the PDF, the saved image and whatever gets shared to WhatsApp are
// all rasterised from that same node.
const THERMAL_PDF_WIDTH_MM = 80;

async function renderReceiptCanvas(elementId) {
  const element = document.getElementById(elementId);
  if (!element) throw new Error("Receipt content not found.");
  try {
    // Preferred path: the browser renders its own layout, so the shared bill is
    // the preview. See utils/domToCanvas.js for what html2canvas got wrong.
    return await nodeToCanvas(element, { scale: 2, background: "#ffffff" });
  } catch (error) {
    console.warn("SVG receipt render failed, falling back to html2canvas", error);
    return html2canvas(element, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
  }
}

// One page, sized to the bill. Deriving the page height from the raw pixel
// height (which is 2x, because the canvas is rendered at scale 2) left a blank
// tail roughly as long as the receipt itself on every PDF.
function canvasToPdf(canvas) {
  const height = Math.max(40, (canvas.height * THERMAL_PDF_WIDTH_MM) / canvas.width);
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: [THERMAL_PDF_WIDTH_MM, height] });
  // "SLOW" = deflate the bitmap. jsPDF embeds it raw otherwise, which turned a
  // 117KB receipt image into a 1.7MB PDF — too big to send over a shop's data
  // connection, for a page that is almost entirely white.
  pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, THERMAL_PDF_WIDTH_MM, height, undefined, "SLOW");
  return pdf;
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not render the receipt image."))),
      "image/png"
    );
  });
}

/**
 * Build the receipt as a real File so it can be shared or saved.
 * `format`: "image" (PNG — previews inline in WhatsApp) or "pdf".
 */
export async function buildReceiptFile(elementId = "pos-receipt-print-area", { format = "image", filename } = {}) {
  const canvas = await renderReceiptCanvas(elementId);
  const isPdf = format === "pdf";
  const blob = isPdf ? canvasToPdf(canvas).output("blob") : await canvasToPngBlob(canvas);
  const name = filename || `receipt-${Date.now()}.${isPdf ? "pdf" : "png"}`;
  return new File([blob], name, { type: isPdf ? "application/pdf" : "image/png" });
}

export async function downloadReceiptPdf(elementId = "pos-receipt-print-area", filename) {
  const canvas = await renderReceiptCanvas(elementId);
  canvasToPdf(canvas).save(filename || `receipt-${Date.now()}.pdf`);
}

export function saveFile(file, filename) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename || file.name || "receipt";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function canShareFiles(files) {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files })
  );
}

/**
 * Hand the file to the OS share sheet — the one place WhatsApp, SMS and email
 * all appear on a phone, with the contact picker the owner already knows.
 * Returns how it went so the caller can fall back to a plain download on a
 * desktop browser that cannot share files.
 */
export async function shareFiles(files, { title, text } = {}) {
  if (!canShareFiles(files)) return "unsupported";
  try {
    await navigator.share({ files, title, text });
    return "shared";
  } catch (error) {
    if (error?.name === "AbortError") return "cancelled";
    return "unsupported";
  }
}

export { whatsappNumber, whatsappLink, smsLink } from "../utils/contactLinks.js";

export function formatMoney(value) {
  return Number(value || 0).toLocaleString();
}
