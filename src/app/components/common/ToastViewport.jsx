import { AlertCircle, CheckCircle, X } from "lucide-react";

function ToastViewport({ toasts, onDismiss }) {
 if (!toasts.length) return null;

 return (
 <div className="fixed right-4 top-4 z-[70] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 sm:right-6 sm:top-6">
 {toasts.map((toast) => {
 const isError = toast.type === "error";
 const Icon = isError ? AlertCircle : CheckCircle;

 return (
 <div
 key={toast.id}
 className={`flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg ${
 isError ? "border-red-200 bg-red-50 text-red-700" : "border-green-200 bg-green-50 text-green-700"
 }`}
 >
 <Icon size={18} className="mt-0.5 flex-shrink-0" />
 <p className="min-w-0 flex-1 text-sm font-semibold leading-5">{toast.message}</p>
 <button
 type="button"
 onClick={() => onDismiss(toast.id)}
 className="rounded-lg p-1 opacity-70 transition hover:bg-white/70 hover:opacity-100"
 aria-label="Dismiss notification"
 >
 <X size={14} />
 </button>
 </div>
 );
 })}
 </div>
 );
}

export { ToastViewport };
