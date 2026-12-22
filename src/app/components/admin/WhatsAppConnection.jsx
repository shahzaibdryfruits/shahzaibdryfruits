import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MessageCircle, Loader2, RefreshCw, Unplug } from "lucide-react";
import { whatsappGateway } from "../../services/whatsappGateway.js";

export function WhatsAppConnection() {
  const { t } = useTranslation("common");
  const [connection, setConnection] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [now, setNow] = useState(Date.now());
  const mounted = useRef(true);
  const generation = useRef(0);
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    let polling = false;
    async function refresh() {
      if (polling) return;
      polling = true;
      const revision = generation.current;
      try {
        const result = await whatsappGateway("status", AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
        if (mounted.current && revision === generation.current) { setConnection(result); setError(""); }
      } catch (err) {
        if (mounted.current && !controller.signal.aborted && revision === generation.current) {
          setConnection(null);
          setError(err.message === "waConnectAccessDenied" ? err.message : "waConnectUnavailable");
        }
      } finally { polling = false; }
    }
    refresh();
    const timer = setInterval(() => { setNow(Date.now()); refresh(); }, 4000);
    return () => { mounted.current = false; controller.abort(); clearInterval(timer); };
  }, []);
  async function run(action) {
    generation.current++;
    setBusy(true);
    setError("");
    try {
      const result = await whatsappGateway(action);
      if (mounted.current) { setConnection(result); setNow(Date.now()); setConfirmDisconnect(false); }
    } catch (err) {
      if (mounted.current) setError(err.message === "waConnectAccessDenied" ? err.message : "waConnectUnavailable");
    } finally { if (mounted.current) setBusy(false); }
  }
  const expired = connection?.state === "qr" && connection.qrExpiresAt <= now;
  const state = expired ? "qr_expired" : connection?.state === "ready" && connection.queueReady === false ? "storage_error" : connection?.state || "unavailable";
  const qr = state === "qr" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(connection?.qrDataUrl || "") ? connection.qrDataUrl : null;
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-5 sm:p-6 shadow-sm">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center"><MessageCircle size={20} className="text-emerald-700" /></div>
        <div><h2 className="text-lg font-bold text-gray-700">{t("waConnectTitle")}</h2>{connection?.sender && <p className="text-xs text-gray-500" dir="ltr">+{connection.sender}</p>}</div>
      </div>
      <p className="text-sm text-gray-600">{t("waConnectShop")}</p>
      <p role="status" className={`mt-3 rounded-xl px-3 py-2 text-sm font-semibold ${state === "ready" ? "bg-emerald-50 text-emerald-800" : "bg-gray-50 text-gray-700"}`}>{t(`waConnect_${state}`, { defaultValue: t("waConnect_error") })}</p>
      {qr && <div className="mt-4 space-y-3"><img src={qr} alt={t("waConnectQrAlt")} width="280" height="280" className="mx-auto w-full max-w-[280px] rounded-xl border border-gray-200 bg-white p-2" /><p className="text-sm text-gray-600">{t("waConnectInstructions")}</p><p className="text-xs text-gray-500">{t("waConnectQrExpiry")}</p></div>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{t(error)}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy || ["ready", "storage_error", "connecting", "authenticated", "qr"].includes(state)} onClick={() => run("connect")} className="flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}{t("waConnectButton")}</button>
        {["ready", "storage_error", "connecting", "authenticated", "qr", "qr_expired"].includes(state) && <button type="button" disabled={busy} onClick={() => setConfirmDisconnect(true)} className="flex items-center gap-2 rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700"><Unplug size={16} />{t("waDisconnectButton")}</button>}
      </div>
      {confirmDisconnect && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><p>{t("waDisconnectConfirm")}</p><div className="mt-3 flex gap-2"><button type="button" disabled={busy} onClick={() => run("disconnect")} className="rounded-lg bg-red-700 px-3 py-2 font-semibold text-white">{t("waDisconnectButton")}</button><button type="button" onClick={() => setConfirmDisconnect(false)} className="rounded-lg border border-gray-300 px-3 py-2">{t("cancel")}</button></div></div>}
      <p className="mt-4 text-xs text-gray-500">{t("waConnectKeepRunning")}</p>
    </section>
  );
}
