import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { ReceiptModal } from "../employee/ReceiptModal.jsx";
import { buildReceiptRecord } from "../../services/receiptService.js";
import { receiptLookupStore } from "../../services/receiptLookupService.js";
import { resolveCustomerReceipt } from "../../utils/receiptLookup.js";

export function CustomerBillReceipt({ customer, entry, storeInfo, printerSettings, t, isRTL, onClose }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ receipt: null, error: "" });
  useEffect(() => {
    let active = true;
    setState({ receipt: null, error: "" });
    resolveCustomerReceipt(customer, entry, receiptLookupStore).then(receipt => {
      if (!active) return;
      const preview = buildReceiptRecord(receipt, { generatedAt: receipt.generatedAt || receipt.createdAt || receipt.date || new Date().toISOString() });
      const document = !receipt.generatedAt && !receipt.createdAt ? { ...preview, displayDate: receipt.date, displayTime: "" } : preview;
      setState({ receipt: document, error: "" });
    }).catch(error => {
      if (active) setState({ receipt: null, error: String(error.code || "").startsWith("historyReceipt") || error.code === "historyNotSaleReceipt" ? error.code : "historyReceiptLoadFailed" });
    });
    return () => { active = false; };
  }, [customer, entry, attempt]);
  if (state.receipt) return <ReceiptModal receipt={state.receipt} storeInfo={storeInfo} printerSettings={printerSettings} t={t} isRTL={isRTL} onClose={onClose} />;
  return <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={t("printShareHistoryReceipt")} className="bg-white rounded-2xl p-5 max-w-sm w-full" onClick={event => event.stopPropagation()}>
      <div className="flex items-center justify-between gap-3 mb-3"><h3 className="font-bold text-gray-900">{t("printShareHistoryReceipt")}</h3><button type="button" aria-label={t("close")} onClick={onClose} className="p-2 rounded-xl hover:bg-gray-100"><X size={18} /></button></div>
      {state.error ? <><p role="alert" className="text-sm text-red-700">{t(state.error)}</p><p className="mt-2 text-xs text-gray-500">{t("historyReceiptOriginalOnly")}</p><button type="button" onClick={() => setAttempt(value => value + 1)} className="mt-4 text-sm font-bold text-emerald-700 underline">{t("retryReceiptLookup")}</button></>
      : <p role="status" className="flex items-center gap-2 text-sm text-gray-600"><Loader2 size={18} className="animate-spin" />{t("loadingHistoryReceipt")}</p>}
    </div>
  </div>;
}
