import { SHOP_THEMES } from "../../utils/shopBranding.js";
import { useEffect, useState } from "react";
import { WhatsAppConnection } from "./WhatsAppConnection.jsx";
import { useApp } from "../../context/AppContext.jsx";
import { Globe, Store, Printer, Save, CheckCircle } from "lucide-react";
function Settings() {
 const {
 t,
 language,
 setLanguage,
 storeInfo,
 printerSettings,
 saveSettings,
 firebaseReady,
 firebaseError
 } = useApp();
 const [localStore, setLocalStore] = useState(storeInfo);
 const [localPrinter, setLocalPrinter] = useState(printerSettings);
 const [saved, setSaved] = useState(false);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState(null);
 useEffect(() => {
 setLocalStore(storeInfo);
 }, [storeInfo]);
 useEffect(() => {
 setLocalPrinter(printerSettings);
 }, [printerSettings]);
 const handleSave = async () => {
 setSaving(true);
 setError(null);
 try {
 await saveSettings(localStore, localPrinter);
 setSaved(true);
 setTimeout(() => setSaved(false), 2500);
 } catch (err) {
 setError(err instanceof Error ? err.message : "Unable to save settings.");
 } finally {
 setSaving(false);
 }
 };
 return <div className="space-y-6 max-w-2xl">
 <h1 className="text-xl sm:text-2xl font-bold text-gray-800">{t("settings")}</h1>

 <div
 className={`rounded-xl border px-4 py-3 text-sm font-medium ${firebaseReady ? "border-green-100 bg-green-50 text-green-700" : "border-amber-100 bg-amber-50 text-amber-700"}`}
 >
 {firebaseReady ? "Firebase connected. Data is syncing with Firestore." : firebaseError}
 </div>

 {error && <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
 {error}
 </div>}

 <WhatsAppConnection />

 {
 /* Language */
 }
 <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
 <div className="flex items-center gap-3 mb-5">
 <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center">
 <Globe size={20} className="text-blue-600" />
 </div>
 <h2 className="text-lg font-bold text-gray-700">{t("language")}</h2>
 </div>
 <div className="flex gap-3">
 <button
 onClick={() => setLanguage("en")}
 className={`flex-1 py-4 rounded-xl font-semibold border-2 transition-all ${language === "en" ? "border-green-500 bg-green-50 text-green-700" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
 >
 EN {t("english")}
 </button>
 <button
 onClick={() => setLanguage("ur")}
 className={`flex-1 py-4 rounded-xl font-semibold border-2 transition-all ${language === "ur" ? "border-green-500 bg-green-50 text-green-700" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
 >
 UR {t("urdu")}
 </button>
 </div>
 {language === "ur" && <p className="mt-3 text-sm text-amber-600 bg-amber-50 rounded-lg px-3 py-2">
 RTL layout is enabled for Urdu. The interface will display right-to-left.
 </p>}
 </div>

 {
 /* Store Info */
 }
 <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
 <div className="flex items-center gap-3 mb-5">
 <div className="w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center">
 <Store size={20} className="text-green-600" />
 </div>
 <div><h2 className="text-lg font-bold text-gray-700">{t("storeInfo")}</h2><p className="text-xs text-gray-500 mt-1">{t("storeNameHint")}</p></div>
 </div>
 <div className="space-y-4">
 {[
 { label: t("storeName"), key: "name" },
 { label: t("storeAddress"), key: "address" },
 { label: t("storePhone"), key: "phone" }
 ].map(({ label, key }) => <div key={key}>
 <label htmlFor={`store-${key}`} className="block text-sm font-semibold text-gray-700 mb-1">{label}</label>
 <input
 id={`store-${key}`}
 type="text"
 maxLength={key === "name" ? 100 : undefined}
 required={key === "name"}
 value={localStore[key]}
 onChange={(e) => setLocalStore({ ...localStore, [key]: e.target.value })}
 className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none"
 />
 </div>)}
 </div>
 </div>

 <section className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
 <h2 className="text-lg font-bold text-gray-700">{t("mainColor")}</h2>
 <p className="text-xs text-gray-500 mt-1 mb-4">{t("mainColorHint")}</p>
 <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
 {SHOP_THEMES.map(theme => <button
 key={theme.id}
 type="button"
 aria-pressed={localStore.themeColor === theme.id}
 onClick={() => setLocalStore({ ...localStore, themeColor: theme.id })}
 className={`flex items-center gap-2 rounded-xl border-2 px-3 py-3 text-sm font-semibold ${localStore.themeColor === theme.id ? "border-gray-800 bg-gray-50 text-gray-900" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
 >
 <span aria-hidden="true" className="h-6 w-6 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: theme.color }} />
 <span>{t(`theme_${theme.id}`)}</span>
 {localStore.themeColor === theme.id && <CheckCircle size={16} className="ms-auto shrink-0" />}
 </button>)}
 </div>
 </section>

 {
 /* Printer */
 }
 <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
 <div className="flex items-center gap-3 mb-5">
 <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center">
 <Printer size={20} className="text-purple-600" />
 </div>
 <h2 className="text-lg font-bold text-gray-700">{t("printerSettings")}</h2>
 </div>
 <div className="space-y-4">
 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1">{t("paperSize")}</label>
 <select
 value={localPrinter.paperSize}
 onChange={(e) => setLocalPrinter({ ...localPrinter, paperSize: e.target.value })}
 className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none"
 >
 <option value="58mm">58mm (Small)</option>
 <option value="80mm">80mm (Standard)</option>
 <option value="A4">A4 (Full Page)</option>
 </select>
 </div>
 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1">{t("receiptHeader")}</label>
 <input
 type="text"
 value={localPrinter.header}
 onChange={(e) => setLocalPrinter({ ...localPrinter, header: e.target.value })}
 className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none"
 />
 </div>
 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1">{t("receiptFooter")}</label>
 <input
 type="text"
 value={localPrinter.footer}
 onChange={(e) => setLocalPrinter({ ...localPrinter, footer: e.target.value })}
 className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none"
 />
 </div>
 </div>
 </div>

 {
 /* Save */
 }
 <button
 onClick={handleSave}
 disabled={saving}
 className={`w-full flex items-center justify-center gap-2 py-4 rounded-xl font-bold text-lg transition-all disabled:bg-gray-300 ${saved ? "bg-green-500 text-white" : "bg-green-600 hover:bg-green-700 text-white"}`}
 >
 {saved ? <CheckCircle size={22} /> : <Save size={22} />}
 {saving ? "Saving..." : saved ? "Saved!" : t("saveChanges")}
 </button>
 </div>;
}
export {
 Settings
};
