import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { useTranslation } from "react-i18next";
import { db } from "../../firebase.js";
import { receiptRecipient } from "../../utils/whatsappReceipt.js";

export function WhatsAppReceiptStatus({ receipt }) {
  const { t } = useTranslation("common");
  const [result, setResult] = useState(null);
  const requestId = receipt?.whatsappRequest?.id;
  const receiptId = receipt?.id;
  useEffect(() => {
    setResult(null);
    if (!db || !receiptId || !requestId) return;
    return onSnapshot(doc(db, "whatsappDeliveries", receiptId, "requests", requestId),
      snapshot => setResult({ requestId, ...(snapshot.data() || { status: "waiting" }) }),
      () => setResult({ requestId, status: "unavailable" }));
  }, [receiptId, requestId]);
  if (!receipt) return null;
  const delivery = result?.requestId === requestId ? result : null;
  const state = delivery?.status || "waiting";
  const status = !requestId ? (receiptRecipient(receipt) ? "noConsent" : "noPhone") : state;
  const successful = ["accepted", "sent", "delivered", "read"].includes(status);
  return (
    <div role="status" className={`rounded-xl border p-3 text-start text-xs print:hidden ${successful ? "border-emerald-100 bg-emerald-50 text-emerald-900" : "border-amber-100 bg-amber-50 text-amber-900"}`}>
      <p className="font-semibold">{t(`waStatus_${status}`, { defaultValue: t("waStatus_failed") })}</p>
      <p className="mt-1">{delivery?.sender ? t("waSenderNumber", { phone: `+${delivery.sender}` }) : t("waSender")}{requestId ? ` · +${receipt.whatsappRequest.recipient}` : ""}</p>
      {delivery?.failure === "not_on_whatsapp" && <p className="mt-1">{t("waNotOnWhatsApp")}</p>}
      {["failed", "uncertain", "unavailable", "not_configured"].includes(status) && <p className="mt-1">{t("waSavedHint")}</p>}
    </div>
  );
}
