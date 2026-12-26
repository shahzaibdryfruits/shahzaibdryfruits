import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  MessageSquare,
  Copy,
  Share2,
  X
} from "lucide-react";
import {
  buildReceiptFile,
  saveFile,
  shareFiles,
  whatsappLink,
  smsLink
} from "../../services/receiptService.js";
import { makeTr } from "../../utils/tr.js";
import { initialShareRecipient, whatsappSharePlan } from "../../utils/whatsappShare.js";

// WhatsApp's dark brand green. The familiar #25D366 carries white text at
// only 1.98:1 — below the 4.5:1 floor this app's palette was rebuilt to meet
// — while #075E54 is just as recognisable at 7.67:1.
const WHATSAPP_GREEN = "#075E54";
const WHATSAPP_GREEN_HOVER = "#054c44";

/**
 * Off-screen host for anything that gets printed AND shared as a file.
 *
 * `display: none` is not usable here: printThermal() only needs innerHTML, but
 * the share path rasterises the node itself and reads offsetWidth/offsetHeight,
 * which are 0 on a hidden element. So the slip is laid out for real and parked
 * off the left edge of the viewport.
 *
 * Two levels on purpose — the outer div does the parking, the inner (the one
 * that carries `id`) stays statically positioned. nodeToCanvas() inlines the
 * target's own computed styles, so a `position: fixed; left: -10000px` on the
 * rasterised node itself would paint it outside the SVG and produce a blank
 * image.
 */
function PrintArea({ id, isRTL = false, width = 320, children }) {
  return (
    <div
      aria-hidden="true"
      className="fixed top-0 pointer-events-none print:hidden"
      style={{ left: "-10000px" }}
    >
      <div
        id={id}
        dir={isRTL ? "rtl" : "ltr"}
        style={{ width: `${width}px`, padding: "12px", background: "#ffffff" }}
      >
        {children}
      </div>
    </div>
  );
}

// Direct WhatsApp links address the chosen number with text. File sharing uses
// the OS picker, which cannot pass a recipient number into WhatsApp.
function ShareSheet({
  elementId,
  title,
  subtitle,
  filenameBase = "document",
  shareTitle,
  message = "",
  phone = "",
  phone2 = "",
  onClose,
  t
}) {
  const tr = makeTr(t);
  const [format, setFormat] = useState("image");
  const [busy, setBusy] = useState("");
  const sourceKey = JSON.stringify([elementId, filenameBase, message]);
  const [preparedState, setPreparedState] = useState({ key: "", files: {} });
  const prepared = preparedState.key === sourceKey ? preparedState.files : {};
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState("");
  const [copyError, setCopyError] = useState("");
  const filesRef = useRef({ key: "", files: {} });
  const [recipient, setRecipient] = useState(() => initialShareRecipient(phone, phone2));
  const [copied, setCopied] = useState(false);
  const whatsapp = whatsappSharePlan(recipient, message);
  const validRecipient = whatsapp.canOpen;
  const detailsLabel = tr("detailsToShare", "Details to share");
  const copyMessage = async () => {
    setCopyError("");
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setCopyError(tr("copyFailed", "Could not copy. Select and copy the details below."));
    }
  };

  useEffect(() => { setCopied(false); setSaved(null); setError(""); setCopyError(""); }, [sourceKey]);

  const fileFor = useCallback(
    (fmt) => {
      if (filesRef.current.key !== sourceKey) filesRef.current = { key: sourceKey, files: {} };
      const cache = filesRef.current.files;
      if (!cache[fmt]) {
        cache[fmt] = buildReceiptFile(elementId, {
          format: fmt,
          filename: `${filenameBase}.${fmt === "pdf" ? "pdf" : "png"}`
        }).catch((err) => {
          delete cache[fmt];
          throw err;
        });
      }
      return cache[fmt];
    },
    [elementId, filenameBase, sourceKey]
  );

  useEffect(() => {
    let cancelled = false;
    fileFor(format)
      .then((file) => !cancelled && setPreparedState((prev) => ({ key: sourceKey, files: { ...(prev.key === sourceKey ? prev.files : {}), [format]: file } })))
      .catch(() => !cancelled && setError(tr("shareFailed", "Could not prepare the file. Please try again.")));
    return () => {
      cancelled = true;
    };
  }, [fileFor, format, sourceKey]);

  const run = async (action) => {
    setError("");
    setSaved(null);
    setBusy(action);
    try {
      // Use the prebuilt file so opening the share sheet keeps the tap activation.
      const file = prepared[format] || await fileFor(format);
      if (action === "save") {
        saveFile(file, file.name);
        setSaved({ name: file.name, needsAttachment: true });
        return;
      }
      if (!prepared[format]) {
        setPreparedState((prev) => ({ key: sourceKey, files: { ...(prev.key === sourceKey ? prev.files : {}), [format]: file } }));
        return; // A fresh tap is needed after rendering a file.
      }
      const outcome = await shareFiles([file], { title: shareTitle || title });
      if (outcome === "shared") {
        onClose();
        return;
      }
      if (outcome === "cancelled") return;
      // Browsers without file sharing can still save the document.
      saveFile(file, file.name);
      setSaved({ name: file.name, needsAttachment: true });
    } catch (err) {
      console.error("Share failed", err);
      setError(tr("shareFailed", "Could not prepare the file. Please try again."));
    } finally {
      setBusy("");
    }
  };

  const preparing = !prepared[format];

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 truncate">{title}</h3>
            {subtitle && <p className="text-xs text-gray-500 break-words mt-1">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label={tr("close", "Close")}
            className="p-2 -me-2 hover:bg-gray-100 rounded-xl transition-colors flex-shrink-0"
          >
            <X size={18} className="text-gray-500" />
          </button>
        </div>

        <div className="p-5 pt-4 space-y-2.5">
          <label className="block text-xs font-bold text-gray-600">
            {tr("recipientPhone", "Recipient phone")}
            <input type="tel" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="03XX XXXXXXX" dir="ltr" className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-emerald-400/50" />
          </label>
          {phone && phone2 && phone !== phone2 && (
            <div className="flex flex-wrap gap-2">
              {[phone, phone2].map((number) => (
                <button key={number} type="button" onClick={() => setRecipient(number)} dir="ltr" className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border ${recipient === number ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-gray-200 text-gray-600"}`}>{number}</button>
              ))}
            </div>
          )}
          {whatsapp.needsCopy && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p>{tr("whatsappLongDetails", "This statement is long. Copy all details, open the customer's chat, then paste them. Image/PDF sharing also includes the complete statement.")}</p>
            <button type="button" onClick={copyMessage} className="mt-2 inline-flex items-center gap-1.5 font-bold underline"><Copy size={14} />{copied ? tr("copied", "Copied") : tr("copyAllDetails", "Copy all details")}</button>
          </div>}
          <a
            href={validRecipient ? whatsapp.url : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!validRecipient}
            onClick={event => { if (!validRecipient) event.preventDefault(); }}
            style={{ backgroundColor: WHATSAPP_GREEN }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = WHATSAPP_GREEN_HOVER)}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = WHATSAPP_GREEN)}
            className={`w-full min-h-14 px-3 py-3 rounded-2xl text-white font-bold flex items-center justify-center gap-2.5 transition-colors shadow-sm ${!validRecipient ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            <MessageCircle size={19} />
            {whatsapp.needsCopy ? tr("openWhatsappChat", "Open WhatsApp chat") : tr("whatsappToNumber", "WhatsApp to this number")}
          </a>
          <p className="text-xs text-gray-500">{whatsapp.needsCopy ? tr("whatsappPasteHint", "Paste the copied details into this number's chat and tap Send in WhatsApp.") : tr("whatsappDirectHint", "Opens the number above with the details filled in if it uses WhatsApp. Review the message and tap Send there.")}</p>
          <a href={validRecipient ? smsLink(recipient, message) : undefined} aria-disabled={!validRecipient} onClick={(e) => { if (!validRecipient) e.preventDefault(); }} className={`w-full h-12 rounded-2xl bg-sky-50 border border-sky-200 text-sky-800 font-semibold text-sm flex items-center justify-center gap-2 ${!validRecipient ? "opacity-50" : ""}`}>
            <MessageSquare size={17} />{tr("sendBySms", "Send receipt by SMS")}
          </a>
          <p className="text-xs text-gray-500">{tr("smsFallbackHint", "SMS sends the receipt as text to the phone number above.")}</p>
          {!validRecipient && <p className="text-xs text-amber-700">{tr("enterRecipient", "Enter a valid phone number for WhatsApp or SMS.")}</p>}
          <details open={whatsapp.needsCopy || undefined} className="rounded-xl border border-gray-200 p-3 text-xs text-gray-600">
            <summary className="cursor-pointer font-semibold">{detailsLabel}</summary>
            <textarea readOnly value={message} aria-label={detailsLabel} className="mt-2 w-full h-36 border border-gray-200 rounded-lg p-2 text-xs" />
            <button type="button" onClick={copyMessage} className="mt-2 flex items-center gap-1.5 text-emerald-700 font-semibold"><Copy size={14} />{copied ? tr("copied", "Copied") : tr("copyAllDetails", "Copy all details")}</button>
          </details>
          {copyError && <p role="alert" className="text-xs text-red-600">{copyError}</p>}

          <div className="border-t border-gray-100 pt-4 mt-4">
            <p className="text-xs font-bold text-gray-600 mb-2">{tr("shareReceiptFile", "Share image / PDF")}</p>
            <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl">
              {[
                { id: "image", icon: ImageIcon, label: tr("asImage", "Image") },
                { id: "pdf", icon: FileText, label: tr("asPdf", "PDF") }
              ].map(option => <button key={option.id} type="button" onClick={() => setFormat(option.id)} aria-pressed={format === option.id}
                className={`h-9 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${format === option.id ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
                <option.icon size={15} />{option.label}
              </button>)}
            </div>
          </div>

          <button
            onClick={() => run("apps")}
            disabled={!!busy || (preparing && !error)}
            className="w-full h-12 rounded-2xl bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-60 text-gray-700 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            {busy === "apps" ? <Loader2 size={17} className="animate-spin" /> : <Share2 size={17} />}
            {tr("shareFileChooseContact", "Share file — choose contact")}
          </button>
          <p className="text-xs text-gray-500">{tr("whatsappFileHint", "Image/PDF sharing opens your device's share picker. Choose WhatsApp and then the contact there.")}</p>

          <button
            onClick={() => run("save")}
            disabled={!!busy || (preparing && !error)}
            className="w-full h-12 rounded-2xl bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-60 text-gray-700 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            {busy === "save" ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
            {tr("saveToDevice", "Save to device")}
          </button>

          {preparing && !error && (
            <p className="text-xs text-gray-400 text-center pt-0.5">
              {tr("preparingFile", "Preparing…")}
            </p>
          )}

          {error && <p className="text-xs font-semibold text-red-600 text-center pt-0.5">{error}</p>}

          {saved && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 mt-1">
              <p className="text-sm font-bold text-emerald-900 flex items-center gap-1.5">
                <Check size={15} /> {tr("fileSaved", "Saved to your device")}
              </p>
              <p className="text-[11px] text-emerald-700 mt-0.5 break-all">{saved.name}</p>
              {saved.needsAttachment && (
                <div className="mt-2 space-y-2">
                  <p className="text-xs text-emerald-900">{tr("whatsappSavedFileHint", "Open this number's WhatsApp chat and attach the saved image/PDF with the attachment button.")}</p>
                  {validRecipient && <a href={whatsappLink(recipient)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-900 underline"><MessageCircle size={15} />{tr("openWhatsappChat", "Open WhatsApp chat")}</a>}
                </div>
              )}

            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export { ShareSheet, PrintArea, WHATSAPP_GREEN, WHATSAPP_GREEN_HOVER };
