import { useEffect, useState } from "react";
import { billNumberToken, watchReceiptMatches } from "../utils/receiptLookup.js";
import { receiptLookupStore } from "../services/receiptLookupService.js";

export function useReceiptNumberSearch(value) {
  const token = billNumberToken(value);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ key: "", receipts: [], pending: false, failed: false });
  useEffect(() => {
    setState({ key: token, receipts: [], pending: Boolean(token), failed: false });
    if (!token) return;
    let stop;
    let active = true;
    const timer = setTimeout(() => {
      stop = watchReceiptMatches(token, receiptLookupStore, result => {
        if (active) setState({ key: token, ...result });
      });
    }, 300);
    return () => { active = false; clearTimeout(timer); stop?.(); };
  }, [token, attempt]);
  const current = token && state.key === token ? state : { receipts: [], pending: Boolean(token), failed: false };
  return { ...current, token, retry: () => { setState({ key: "", receipts: [], pending: true, failed: false }); setAttempt(value => value + 1); } };
}
