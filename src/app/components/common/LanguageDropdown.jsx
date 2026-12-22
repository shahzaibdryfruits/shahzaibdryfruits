import { useMemo, useState, useEffect, useRef } from "react";
import { Globe, ChevronDown } from "lucide-react";
import { useApp } from "../../context/AppContext.jsx";
import { useDropdownPosition } from "../../../hooks/useDropdownPosition.js";

const LANG_OPTIONS = [
  { code: "en", label: "English" },
  { code: "ur", label: "اردو" },
];

export function LanguageDropdown() {
  const { language, setLanguage } = useApp();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  const { triggerRef, dropdownRef, position } = useDropdownPosition();

  const selected = useMemo(() => {
    const found = LANG_OPTIONS.find((o) => o.code === language);
    return found || LANG_OPTIONS[0];
  }, [language]);

  useEffect(() => {
    const onDocMouseDown = (e) => {
      if (!open) return;
      const el = wrapperRef.current;
      if (!el) return;
      if (el.contains(e.target)) return;
      setOpen(false);
    };

    const onKeyDown = (e) => {
      if (!open) return;
      if (e.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative" aria-label="Language">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 border border-gray-200 bg-white hover:bg-gray-50 rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-emerald-50 text-emerald-700">
          <Globe size={13} />
        </span>
        <span className="truncate max-w-[120px] sm:max-w-[180px]">{selected.label}</span>
        <ChevronDown
          size={14}
          className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          ref={dropdownRef}
          className={`absolute w-52 sm:w-56 bg-white border border-gray-200 rounded-2xl shadow-2xl z-50 overflow-hidden transition-all duration-150 ${
            position.openUp ? "bottom-full mb-2" : "top-full mt-2"
          } sm:end-0 left-0 sm:left-auto`}
          role="listbox"
        >
          <div className="px-3 py-2 border-b border-gray-100 bg-gray-50">
            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Language</p>
          </div>

          <div className="max-h-[240px] overflow-auto">
            {LANG_OPTIONS.map((opt) => {
              const isActive = opt.code === language;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    setLanguage(opt.code);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap flex items-center gap-2 ${
                    isActive
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-gray-50 border border-gray-100">
                    <span className="text-base">{opt.code === "en" ? "🇺🇸" : "🇵🇰"}</span>
                  </span>
                  <span className="flex-1 truncate">{opt.label}</span>
                  {isActive && <span className="text-emerald-700 font-black">✓</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

