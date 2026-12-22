import { WhatsAppReceiptStatus } from "../common/WhatsAppReceiptStatus.jsx";
import { useState } from "react";
import { Printer, Download, X, Pencil, Share2, Loader2 } from "lucide-react";
import {
  downloadReceiptPdf,
  formatMoney,
  receiptText,
  printReceipt,
  THERMAL_ITEMS_PRINT_CSS
} from "../../services/receiptService.js";
import { ShareSheet } from "../common/ShareSheet.jsx";
import { makeTr } from "../../utils/tr.js";
import { sizeLabel } from "../../utils/units.js";

function ReceiptBody({ receipt, storeInfo, printerSettings, t, isRTL }) {
  const isWalkIn = !receipt.customerId || receipt.customerId === "WALK-IN";
  const displayName = isWalkIn ? t("walkIn") : receipt.customerName;
  const grandTotal = Number(receipt.total) || 0;

  const startAlign = isRTL ? "text-right" : "text-left";
  const endAlign = isRTL ? "text-left" : "text-right";

  // Translate a unit label (Bag → تھیلا) when a translation exists, else keep it.
  const unitLabelText = (raw) => {
    if (!raw) return "";
    const key = `unit_${raw}`;
    const v = t(key);
    return v && v !== key ? v : raw;
  };
  // Split a line into its own Qty and Unit columns (unit kept out of the product
  // name). e.g. cotton 25kg → qty "3", unit "cotton 25kg"; weighed → qty "100",
  // unit "g".
  const lineCols = (item, qty) => {
    if (item.measureLabel) {
      const sp = item.measureLabel.indexOf(" ");
      return sp > 0
        ? { qtyText: item.measureLabel.slice(0, sp), unitText: item.measureLabel.slice(sp + 1) }
        : { qtyText: item.measureLabel, unitText: "" };
    }
    const size = sizeLabel(item.unitValue, item.baseUnit);
    const label = unitLabelText(item.unitLabel || item.unit);
    return { qtyText: String(qty), unitText: size ? (label ? `${label} ${size}` : size) : label };
  };

  return (
    <div
      dir={isRTL ? "rtl" : "ltr"}
      className="text-[13px] text-black leading-snug font-sans"
    >
      {/* Store header */}
      <div className="text-center mb-2">
        <p className="text-[19px] font-extrabold text-black">{storeInfo.name}</p>
        <p className="text-[12px] font-semibold text-black">{storeInfo.address}</p>
        <p className="text-[12px] font-semibold text-black">
          {t("tel")}: <span dir="ltr">{storeInfo.phone}</span>
        </p>
        {printerSettings.header && (
          <p className="text-[12px] font-semibold text-black mt-1">{printerSettings.header}</p>
        )}
      </div>

      <div className="border-t-2 border-black" />

      {/* Bill meta + customer — clear key/value rows */}
      <table className="w-full my-1 text-[13px] font-semibold leading-tight">
        <tbody>
          <tr>
            <td className={startAlign}>{t("billNo")}</td>
            <td className={`${endAlign} font-extrabold`} dir="ltr">
              {receipt.billNumber != null ? `#${receipt.billNumber}` : `#${receipt.id}`}
            </td>
          </tr>
          <tr>
            <td className={startAlign}>{t("date")}</td>
            <td className={endAlign} dir="ltr">
              {receipt.displayDate || receipt.date}{receipt.displayTime ? ` ${receipt.displayTime}` : ""}
            </td>
          </tr>
          <tr>
            <td className={startAlign}>{t("customer")}</td>
            <td className={`${endAlign} font-extrabold`}>{displayName}</td>
          </tr>
          {(receipt.customerPhone || receipt.customerPhone2) && (
            <tr>
              <td className={startAlign}>{t("phone")}</td>
              <td className={endAlign} dir="ltr">{[receipt.customerPhone, receipt.customerPhone2].filter(Boolean).join(" / ")}</td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="border-t-2 border-black" />

      {/* Urdu reads these columns from the right; English from the left. */}
      <table dir={isRTL ? "rtl" : "ltr"} className="receipt-items w-full table-fixed border-collapse border border-black my-1 text-[12px] text-black">
        <colgroup>
          <col style={{ width: "11%" }} />
          <col style={{ width: "16%" }} />
          <col style={{ width: "28%" }} />
          <col style={{ width: "16%" }} />
          <col style={{ width: "21%" }} />
          <col style={{ width: "8%" }} />
        </colgroup>
        <thead>
          <tr className="font-extrabold text-black">
            <th scope="col" className="border border-black px-0.5 py-1 text-center">{t("qty")}</th>
            <th scope="col" className="border border-black px-0.5 py-1 text-center">{t("unit")}</th>
            <th scope="col" className={`border border-black px-0.5 py-1 ${startAlign}`}>{t("item")}</th>
            <th scope="col" className={`border border-black px-0.5 py-1 ${endAlign}`}>{t("price")}</th>
            <th scope="col" className={`border border-black px-0.5 py-1 ${endAlign}`}>{t("total")}</th>
            <th scope="col" className="border border-black px-0.5 py-1 text-center">{isRTL ? "نمبر" : "No."}</th>
          </tr>
        </thead>
        <tbody>
          {receipt.items.map((item, index) => {
            const qty = Number(item.qty) || 0;
            const price = Number(item.price) || 0;
            const { qtyText, unitText } = lineCols(item, qty);
            return (
              <tr key={`${item.productId}-${item.category}-${index}`} className="align-top">
                <td className="border border-black px-0.5 py-1 text-center font-bold" dir="ltr">{qtyText}</td>
                <td className="border border-black px-0.5 py-1 text-center font-bold break-words"><bdi>{unitText}</bdi></td>
                <td className={`border border-black px-0.5 py-1 font-bold break-words ${startAlign}`}>{item.name}</td>
                <td className={`border border-black px-0.5 py-1 font-bold ${endAlign}`} dir="ltr">{formatMoney(price)}</td>
                <td className={`border border-black px-0.5 py-1 font-extrabold ${endAlign}`} dir="ltr">{formatMoney(price * qty)}</td>
                <td className="border border-black px-0.5 py-1 text-center font-bold" dir="ltr">{index + 1}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="border-t-2 border-black" />

      {receipt.remainingItems?.length > 0 && (
        <section className="my-2 border-b-2 border-black pb-2">
          <h4 className="font-bold">{isRTL ? "بقایا سامان" : "Remaining items"}</h4>
          <p className="text-[11px]">{isRTL ? "قیمتیں صرف معلومات کے لیے؛ بل کی رقم میں شامل نہیں" : "Reference prices only; excluded from bill total"}</p>
          {receipt.remainingItems.map((item, index) => (
            <div key={index} className="flex justify-between gap-2 py-1 text-[12px]">
              <span className="min-w-0 break-words">{item.name} · {item.qty} {item.unit}</span>
              <span className="shrink-0" dir="ltr">{item.price == null ? "—" : `PKR ${formatMoney(item.price)} / ${item.unit || (isRTL ? "اکائی" : "unit")}`}</span>
            </div>
          ))}
        </section>
      )}

      {/* Totals */}
      <table className="w-full my-1 text-[13px] font-semibold leading-tight">
        <tbody>
          <tr>
            <td className={startAlign}>{t("subtotal")}</td>
            <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.subtotal)}</td>
          </tr>
          {(receipt.discount || 0) > 0 && (
            <tr>
              <td className={startAlign}>{t("discount")}</td>
              <td className={endAlign} dir="ltr">- PKR {formatMoney(receipt.discount)}</td>
            </tr>
          )}
          {(receipt.tax || 0) > 0 && (
            <tr>
              <td className={startAlign}>{t("tax")}</td>
              <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.tax)}</td>
            </tr>
          )}
          {Array.isArray(receipt.expenses) && receipt.expenses.length > 0
            ? receipt.expenses.map((exp, i) => (
                <tr key={i}>
                  <td className={startAlign}>{exp.label || t("expenses")}</td>
                  <td className={endAlign} dir="ltr">PKR {formatMoney(exp.amount)}</td>
                </tr>
              ))
            : (receipt.expense || 0) > 0 && (
                <tr>
                  <td className={startAlign}>{receipt.expenseLabel || t("expenses")}</td>
                  <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.expense)}</td>
                </tr>
              )}
          {/* Only printed once there's an old balance to add — otherwise this
              equals the Grand Total below and would just repeat it. netSubtotal
              is what today's goods/charges actually came to, separate from any
              debt carried in from before. */}
          {(receipt.previousBalance || 0) > 0 && (
            <tr className="border-t border-black">
              <td className={`${startAlign} font-extrabold`}>{t("currentLoan")}</td>
              <td className={`${endAlign} font-extrabold`} dir="ltr">PKR {formatMoney(receipt.netSubtotal)}</td>
            </tr>
          )}
          {(receipt.previousBalance || 0) > 0 && (
            <tr>
              <td className={startAlign}>{t("previousLoan")}</td>
              <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.previousBalance)}</td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="border-t-2 border-black" />
      <div className="flex justify-between items-center py-1 text-[16px] font-extrabold text-black">
        <span>{t("grandTotal")}</span>
        <span dir="ltr">PKR {formatMoney(grandTotal)}</span>
      </div>
      <div className="border-t-2 border-black" />

      <table className="w-full my-1 text-[13px] font-bold leading-tight">
        <tbody>
          <tr>
            <td className={startAlign}>{t("paidAmount")}</td>
            <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.paid)}</td>
          </tr>
          {(receipt.borrowDeduction || 0) > 0 && (
            <tr>
              <td className={startAlign}>{t("paidFromBorrowed")}</td>
              <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.borrowDeduction)}</td>
            </tr>
          )}
          {(receipt.change || 0) > 0 && (
            <tr>
              <td className={startAlign}>{t("changeReturned")}</td>
              <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.change)}</td>
            </tr>
          )}
          {(receipt.remaining || 0) > 0 && (
            <tr className="text-[15px] font-extrabold">
              <td className={startAlign}>{t("remainingLoan")}</td>
              <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.remaining)}</td>
            </tr>
          )}
          {(receipt.borrowDeduction || 0) > 0 && (
            <tr>
              <td className={startAlign}>{t("borrowedBalance")}</td>
              <td className={endAlign} dir="ltr">PKR {formatMoney(receipt.borrowedBalanceAfter)}</td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="border-t-2 border-black mt-2 pt-1.5 text-center">
        <p className="text-[13px] font-bold text-black">{printerSettings.footer || t("thankYou")}</p>
      </div>
    </div>
  );
}

// `onEdit` is optional — when a caller passes it, an Edit button appears
// beside Print so a mistake spotted on the printed bill can be corrected
// without hunting the receipt down again elsewhere.
function ReceiptModal({ receipt, storeInfo, printerSettings, onClose, onEdit, t, isRTL }) {
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const tr = makeTr(t);
  const billRef = receipt.billNumber != null ? `${receipt.billNumber}` : String(receipt.id).slice(0, 8);
  const isWalkIn = !receipt.customerId || receipt.customerId === "WALK-IN";
  const customerPhone = receipt.customerPhone || "";
  // 80mm thermal roll: 80mm physical width, 72.1mm printable; long continuous
  // page (3276mm). A4 falls back to a standard page.
  const isThermal = printerSettings.paperSize !== "A4";
  const printWidth = isThermal ? "72.1mm" : "190mm";
  // 80mm wide, auto length so the page fits the receipt (printer rolls to its
  // own max ~3276mm). A fixed 3276mm height produces one giant blank page.
  const pageSize = isThermal ? "80mm auto" : "A4";

  const handlePrint = () => printReceipt("pos-receipt-print-area");

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadReceiptPdf("pos-receipt-print-area", `bill-${receipt.billNumber ?? receipt.id}.pdf`);
    } catch (error) {
      console.error("PDF download failed", error);
    } finally {
      setDownloading(false);
    }
  };

  if (!receipt) return null;

  const secondaryClass =
    "h-11 flex items-center justify-center gap-1.5 bg-gray-50 hover:bg-gray-100 text-gray-700 rounded-xl font-semibold text-[13px] transition-colors disabled:opacity-50";

  return (
    <>
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={onClose}
      >
        <div
          className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-md max-h-[92dvh] flex flex-col transition-all duration-300"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-3 p-4 border-b border-gray-100 print:hidden flex-shrink-0">
            <div className="min-w-0">
              {/* The printed bill number, not the Firestore id — that id is an
                  implementation detail and overflows the header on a phone. */}
              <h2 className="font-bold text-gray-900 truncate">
                {receipt.billNumber != null ? `Bill #${receipt.billNumber}` : `Receipt #${String(receipt.id).slice(0, 8)}`}
              </h2>
              <p className="text-xs text-gray-500">{tr("thermalPreview", "Thermal preview")}</p>
            </div>
            <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-xl transition-colors flex-shrink-0" aria-label="Close">
              <X size={18} className="text-gray-500" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <div className="mb-3"><WhatsAppReceiptStatus receipt={receipt} /></div>
            <div
              id="pos-receipt-print-area"
              className="mx-auto bg-white border border-gray-200 rounded-xl p-4 sm:p-5 shadow-inner max-w-[320px]"
              style={{ width: "100%" }}
            >
              <ReceiptBody
                receipt={receipt}
                storeInfo={storeInfo}
                printerSettings={printerSettings}
                t={t}
                isRTL={isRTL}
              />
            </div>
          </div>

          {/* Two rows of fixed-height buttons rather than one row of four:
              at this width "Print Receipt" wrapped onto a second line and left
              the row ragged. Print and Share lead — they're what the counter
              actually does with a finished bill — and the rest sit below in
              equal columns. */}
          <div className="p-4 border-t border-gray-100 print:hidden flex-shrink-0 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handlePrint}
                className="h-12 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-sm transition-colors shadow-sm shadow-emerald-100"
              >
                <Printer size={17} />
                {tr("printReceipt", "Print Receipt")}
              </button>
              <button
                onClick={() => setSharing(true)}
                className="h-12 flex items-center justify-center gap-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-800 rounded-xl font-bold text-sm transition-colors"
              >
                <Share2 size={17} />
                {tr("share", "Share")}
              </button>
            </div>
            <div className={`grid gap-2 ${onEdit ? "grid-cols-3" : "grid-cols-2"}`}>
              {onEdit && (
                <button onClick={onEdit} className={secondaryClass}>
                  <Pencil size={15} />
                  {tr("edit", "Edit")}
                </button>
              )}
              <button onClick={handleDownload} disabled={downloading} className={secondaryClass}>
                {downloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                PDF
              </button>
              <button onClick={onClose} className={secondaryClass}>
                <X size={15} />
                {tr("close", "Close")}
              </button>
            </div>
          </div>
        </div>
      </div>

      {sharing && (
        <ShareSheet
          elementId="pos-receipt-print-area"
          title={`${tr("shareBill", "Share bill")} #${billRef}`}
          subtitle={`${isWalkIn ? tr("walkIn", "Walk-in Customer") : receipt.customerName}${customerPhone ? ` \u00b7 ${customerPhone}` : ""}`}
          filenameBase={`bill-${billRef}`}
          shareTitle={`${storeInfo.name} \u2014 ${tr("billNo", "Bill No")} #${billRef}`}
          message={receiptText({ receipt, storeInfo, printerSettings, tr })}
          phone={customerPhone}
          phone2={receipt.customerPhone2 || ""}
          onClose={() => setSharing(false)}
          t={t}
        />
      )}

      <style>{`
        @media print {
          /* 80mm wide thermal roll; length grows to fit (max ~3276mm on the
             printer). Auto height prevents one giant near-empty page. */
          @page { size: ${pageSize}; margin: 0; }
          html, body { margin: 0 !important; padding: 0 !important; background: #fff; }
          /* Hide the whole app; show only the receipt container on <body>. */
          body.printing-receipt > *:not(.receipt-print-live) { display: none !important; }
          body.printing-receipt .receipt-print-live {
            display: block !important;
            width: ${printWidth};
            margin: 0 auto;
            padding: 8px;
            background: #fff;
            color: #000;
            box-sizing: border-box;
            /* finishing border around the printed receipt */
            border: 1.5px solid #000;
            border-radius: 4px;
            direction: ${isRTL ? "rtl" : "ltr"};
          }
          ${THERMAL_ITEMS_PRINT_CSS}
        }
      `}</style>
    </>
  );
}

export { ReceiptModal, ReceiptBody };
