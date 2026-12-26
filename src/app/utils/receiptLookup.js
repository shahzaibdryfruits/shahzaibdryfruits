export function searchText(value) {
  return String(value ?? "").normalize("NFKC").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) % 16)).trim().toLowerCase();
}

export function billNumberToken(value) {
  const text = searchText(value)
    .replace(/^(?:(?:bill|receipt)\s*(?:number|no\.?)?|(?:بل|رسید)\s*(?:نمبر)?)\s*[:#-]?\s*/u, "")
    .replace(/^#\s*/, "").replace(/[,\u066c]/g, "").trim();
  return /^\d{1,15}$/.test(text) && Number.isSafeInteger(Number(text)) ? text : "";
}

export function billNumberValues(token) {
  return token ? [...new Set([Number(token), token, String(Number(token))])] : [];
}

export function exactReceiptNumber(receipt, value) {
  const token = billNumberToken(value);
  const number = billNumberToken(receipt.billNumber ?? receipt.id);
  return Boolean(token && number) && Number(token) === Number(number);
}

export function receiptMatchesSearch(receipt, value) {
  const q = searchText(value);
  if (!q) return true;
  const token = billNumberToken(value);
  return (token && (searchText(receipt.billNumber).includes(token) || exactReceiptNumber(receipt, token))) ||
    [receipt.customerName, receipt.date, receipt.customerPhone, receipt.customerPhone2, receipt.billNumber == null ? receipt.id : ""].some(field => searchText(field).includes(q));
}

export function mergeReceiptResults(recent, found, value = "") {
  const byId = new Map([...recent, ...found].map(receipt => [receipt.id, receipt]));
  return [...byId.values()].filter(receipt => !receipt.deletedAt && receipt.status !== "deleted")
    .sort((a, b) => Number(exactReceiptNumber(b, value)) - Number(exactReceiptNumber(a, value)));
}

// Each source is an equality query or a document read. No archive scan and no
// dependence on the latest-500 listener. Ignore late callbacks after cleanup.
export function watchReceiptMatches(token, store, onState) {
  if (!billNumberToken(token)) { onState({ receipts: [], pending: false, failed: false }); return () => {}; }
  let active = true;
  const sources = [
    ...billNumberValues(token).map(value => ({ kind: "number", value })),
    ...[...new Set([token, String(Number(token))])].map(value => ({ kind: "id", value }))
  ];
  const rows = new Map();
  const ready = new Set();
  const failed = new Set();
  const cleanup = [];
  const emit = () => {
    if (!active) return;
    const byId = new Map([...rows.values()].flat().map(receipt => [receipt.id, receipt]));
    onState({ receipts: [...byId.values()], pending: ready.size < sources.length, failed: failed.size > 0 });
  };
  emit();
  sources.forEach((source, index) => {
    const next = value => { if (!active) return; rows.set(index, value); ready.add(index); failed.delete(index); emit(); };
    const error = () => { if (!active) return; ready.add(index); failed.add(index); emit(); };
    try { cleanup.push(source.kind === "id" ? store.watchId(source.value, next, error) : store.watchNumber(source.value, next, error)); }
    catch { error(); }
  });
  return () => { active = false; cleanup.forEach(stop => stop?.()); };
}

export function isSaleHistoryEntry(entry) {
  return Boolean(entry && !entry.deletedAt && ["", "Bill", "Sale"].includes(entry.type || ""));
}

function receiptProblem(code) { const error = new Error(code); error.code = code; return error; }

export async function resolveCustomerReceipt(customer, entry, store) {
  if (!isSaleHistoryEntry(entry)) throw receiptProblem("historyNotSaleReceipt");
  let record = entry.id ? await store.getById(String(entry.id)) : null;
  if (!record) {
    const token = billNumberToken(entry.billNumber);
    if (token) {
      const sets = await Promise.all(billNumberValues(token).map(value => store.findNumber(value)));
      const candidates = [...new Map(sets.flat().map(row => [row.id, row])).values()]
        .filter(row => !row.deletedAt && (!row.customerId || row.customerId === customer.id));
      if (candidates.length > 1) throw receiptProblem("historyReceiptAmbiguous");
      record = candidates[0] || null;
    }
  }
  if (!record) throw receiptProblem("historyReceiptUnavailable");
  if (record.deletedAt || record.status === "deleted") throw receiptProblem("historyReceiptDeleted");
  if (record.customerId && record.customerId !== customer.id) throw receiptProblem("historyReceiptMoved");
  if (entry.billNumber != null && record.billNumber != null && !exactReceiptNumber(record, entry.billNumber)) throw receiptProblem("historyReceiptMismatch");
  return {
    ...record,
    customerId: record.customerId || customer.id,
    customerName: record.customerName || customer.name,
    customerPhone: record.customerPhone || customer.phone || "",
    customerPhone2: record.customerPhone2 || customer.phone2 || "",
    customerLocation: record.customerLocation || customer.location || ""
  };
}
