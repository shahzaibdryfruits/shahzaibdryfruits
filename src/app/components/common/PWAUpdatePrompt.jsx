import { useRegisterSW } from "virtual:pwa-register/react";
import { useApp } from "../../context/AppContext.jsx";
import { CloudDownload, WifiOff, X } from "lucide-react";

// A till can stay open for days without anyone reloading it, so a newly
// deployed version would otherwise never be picked up. Check hourly.
const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

function PWAUpdatePrompt() {
 const { t } = useApp();
 const {
 offlineReady: [offlineReady, setOfflineReady],
 needRefresh: [needRefresh, setNeedRefresh],
 updateServiceWorker
 } = useRegisterSW({
 onRegisteredSW(_swUrl, registration) {
 if (!registration) return;
 setInterval(() => {
 // Only poll when we're actually online, otherwise every check is a
 // guaranteed failure that pollutes the console.
 if (navigator.onLine) registration.update();
 }, UPDATE_CHECK_INTERVAL_MS);
 }
 });

 if (!offlineReady && !needRefresh) return null;

 // Deliberately never auto-reloads: swapping the bundle mid-sale would lose
 // whatever the cashier had in the cart. The reload is always their choice.
 if (needRefresh) {
 return (
 <div className="fixed inset-x-4 bottom-4 z-[80] mx-auto max-w-sm rounded-2xl border border-emerald-200 bg-white p-4 shadow-xl sm:inset-x-auto sm:right-6">
 <div className="flex items-start gap-3">
 <div className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-50">
 <CloudDownload size={17} className="text-emerald-600" />
 </div>
 <div className="min-w-0 flex-1">
 <p className="text-sm font-bold text-gray-800">{t("updateAvailable")}</p>
 <p className="mt-0.5 text-xs text-gray-500">{t("updateAvailableHint")}</p>
 <div className="mt-3 flex gap-2">
 <button
 type="button"
 onClick={() => updateServiceWorker(true)}
 className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-700"
 >
 {t("reloadNow")}
 </button>
 <button
 type="button"
 onClick={() => setNeedRefresh(false)}
 className="rounded-xl bg-gray-100 px-3.5 py-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-200"
 >
 {t("later")}
 </button>
 </div>
 </div>
 </div>
 </div>
 );
 }

 return (
 <div className="fixed inset-x-4 bottom-4 z-[80] mx-auto flex max-w-sm items-start gap-3 rounded-2xl border border-green-200 bg-green-50 px-4 py-3 shadow-lg sm:inset-x-auto sm:right-6">
 <WifiOff size={17} className="mt-0.5 flex-shrink-0 text-green-700" />
 <p className="min-w-0 flex-1 text-sm font-semibold leading-5 text-green-700">{t("offlineReady")}</p>
 <button
 type="button"
 onClick={() => setOfflineReady(false)}
 className="rounded-lg p-1 text-green-700 opacity-70 transition hover:bg-white/70 hover:opacity-100"
 aria-label="Dismiss"
 >
 <X size={14} />
 </button>
 </div>
 );
}

export { PWAUpdatePrompt };
