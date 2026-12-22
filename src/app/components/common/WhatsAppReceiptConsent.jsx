import { useTranslation } from "react-i18next";
import { receiptRecipient } from "../../utils/whatsappReceipt.js";

export function WhatsAppReceiptConsent({ phone, phone2, consentPhone, onChange }) {
  const { t } = useTranslation("common");
  const recipient = receiptRecipient({ customerPhone: phone, customerPhone2: phone2 });
  return (
    <label className="flex items-start gap-2.5 rounded-xl border border-emerald-100 bg-emerald-50/50 p-3 text-start">
      <input type="checkbox" checked={!!recipient && consentPhone === recipient} disabled={!recipient} onChange={e => onChange(e.target.checked ? recipient : "")} className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700" />
      <span className="min-w-0 text-xs text-gray-700">
        <span className="block font-semibold">{t("waConsent")}</span>
        <span className="mt-1 block">{recipient ? t("waConsentHelp", { phone: `+${recipient}` }) : t("waPhoneNeeded")}</span>
      </span>
    </label>
  );
}
