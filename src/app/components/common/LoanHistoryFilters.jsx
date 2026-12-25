import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Printer, Share2 } from "lucide-react";
import { statementRange } from "../../utils/loanStatementRange.js";

export function LoanHistoryFilters({ range, onChange, onPrint, onShare, onPrintBalance }) {
  const { t } = useTranslation("loans");
  const id = useId();
  const inputs = useRef({});
  const [inputProblems, setInputProblems] = useState({});
  const [resetCount, setResetCount] = useState(0);
  const info = statementRange(range);
  const error = info.error || (Object.values(inputProblems).some(Boolean) ? "invalidStatementDate" : "");
  const validateInputs = () => {
    // A native date field can show a partial date while its value is still "".
    // Check the controls as well as the range before printing or sharing.
    const problems = Object.fromEntries(["start", "end"].map(key => [key, Boolean(inputs.current[key]?.validity.badInput)]));
    setInputProblems(problems);
    return !info.error && !Object.values(problems).some(Boolean);
  };
  return <fieldset className="min-w-0 rounded-2xl border border-gray-200 bg-gray-50 p-3 sm:p-4 mb-5">
    <legend className="px-1 text-sm font-bold text-gray-800">{t("historyAndPrinting")}</legend>
    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3">
      {["start", "end"].map(key => <div key={key} className="min-w-0">
        <label htmlFor={`${id}-${key}`} className="block text-xs font-semibold text-gray-600 mb-1.5">{t(key === "start" ? "historyStartDate" : "historyEndDate")}</label>
        <input key={resetCount} ref={node => { inputs.current[key] = node; }} id={`${id}-${key}`} type="date" value={range[key]} max={key === "start" ? range.end || undefined : undefined} min={key === "end" ? range.start || undefined : undefined}
          onInput={validateInputs} onBlur={validateInputs} onChange={event => onChange({ ...range, [key]: event.target.value })} aria-invalid={Boolean(info.error || inputProblems[key])} aria-describedby={error ? `${id}-error` : undefined}
          className="min-w-0 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400" />
      </div>)}
    </div>
    <div className="flex items-start justify-between gap-3 mt-2">
      <p className="text-xs text-gray-500">{t("historyRangeHint")}</p>
      <button type="button" onClick={() => { setInputProblems({}); setResetCount(count => count + 1); onChange({ start: "", end: "" }); }} className="shrink-0 text-xs font-semibold text-emerald-700 underline underline-offset-2">{t("allHistory")}</button>
    </div>
    {error && <p id={`${id}-error`} role="alert" className="text-xs font-semibold text-red-600 mt-2">{t(error)}</p>}
    <div className="flex flex-wrap gap-2 mt-4">
      <button type="button" disabled={Boolean(error)} onClick={() => { if (validateInputs()) onPrint(); }} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2.5 text-xs sm:text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed"><Printer size={15} />{t("printStatement")}</button>
      <button type="button" disabled={Boolean(error)} onClick={() => { if (validateInputs()) onShare(); }} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 px-3 py-2.5 text-xs sm:text-sm font-bold text-gray-700 disabled:opacity-40 disabled:cursor-not-allowed"><Share2 size={15} />{t("shareStatement")}</button>
      <button type="button" onClick={onPrintBalance} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white hover:bg-emerald-50 px-3 py-2.5 text-xs sm:text-sm font-bold text-emerald-800"><Printer size={15} />{t("printBalanceOnly")}</button>
    </div>
    <p className="text-[11px] text-gray-500 mt-2">{t("balanceOnlyHint")}</p>
  </fieldset>;
}
