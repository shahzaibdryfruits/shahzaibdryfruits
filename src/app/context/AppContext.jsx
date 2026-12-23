import { DEFAULT_SHOP_NAME, shopName, shopTheme, applyShopTheme, loadShopBranding, cacheShopBranding } from "../utils/shopBranding.js";
import { normalizeRemainingItems } from "../utils/remainingItems.js";
import { planReceiptTransfer } from "../utils/receiptTransfer.js";
import { makeWhatsAppRequest, receiptRecipient, whatsappQueueEntry } from "../utils/whatsappReceipt.js";
import { actualCost, productCost, saleFinance, financeDifference, returnFinance, editedItemCost, reportPeriod, FINANCE_FIELDS } from "../utils/finance.js";
import { getLoanCycleStart, loanDueDateFrom } from "../utils/loanReminders.js";
import { validateProductPrices } from "../utils/productPrices.js";
import { normalizeStoreExpenses, storeExpenseTotal } from "../utils/storeExpenses.js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch
} from "firebase/firestore";
import { db, isFirebaseConfigured, firebaseConfig } from "../firebase.js";
import { useAuth } from "./AuthContext.jsx";
import {
  createEmployeeAuthAccount,
  mapAuthError,
  saveEmployeeProfile,
  updateEmployeeAuthPassword
} from "../services/authService.js";
import { ToastViewport } from "../components/common/ToastViewport.jsx";
import i18n from "../../i18n/i18n.js"
import { makePurchaseEntry, normalizePurchases, removePurchase, updatePurchase, validatePurchase } from "../utils/purchases.js";
import { isOnlineTender, planLoanEntryDelete, planPaymentDelete, planPaymentEdit } from "../utils/loanCorrections.js";

const DEFAULT_STORE_INFO = {
  name: DEFAULT_SHOP_NAME,
  themeColor: "yellow",
  address: "",
  phone: ""
};
const DEFAULT_PRINTER_SETTINGS = {
  paperSize: "80mm",
  header: "Thank you for shopping!",
  footer: "Visit us again!"
};
const AppContext = createContext(null);
function readTimestamp(value) {
  if (!value) return void 0;
  if (typeof value === "string") return value;
  if (typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return value.toDate().toISOString();
  }
  return void 0;
}
function todayKey() {
  return reportPeriod("today").end;
}
// `2025-09-01` for any day in September. Receipt `date` is this same
// en-CA (ISO-shaped) string, so a lexicographic >= is a real date comparison.
function monthStartKey() {
  return `${todayKey().slice(0, 7)}-01`;
}
// How long a lazily-acquired collection listener is kept open after the last
// screen using it unmounts. Long enough to cover normal navigation around the
// app, short enough that a till left on the POS all day isn't holding listeners
// on collections nobody is looking at.
const LAZY_LISTENER_IDLE_MS = 5 * 60 * 1000;

// ── Offline-safe bill numbering ────────────────────────────────────────────
// See allocateBillNumber() for why numbers are handed out in reserved blocks
// rather than one transaction per sale.
const BILL_NUMBER_SEED = 1000;
const BILL_BLOCK_SIZE = 100;
// Blocks are topped back up to this many whenever the device is online, so an
// outage always starts with 100–200 numbers in hand (2–4 days at 50 bills/day)
// rather than however little happened to be left in the current block.
const BILL_BLOCK_MIN_BLOCKS = 2;
const BILL_BLOCK_KEY = "bill_number_blocks";
function readBillBlocks() {
  try {
    const parsed = JSON.parse(localStorage.getItem(BILL_BLOCK_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (block) => Number.isFinite(block?.next) && Number.isFinite(block?.end) && block.next <= block.end
    );
  } catch {
    return [];
  }
}
function writeBillBlocks(blocks) {
  try {
    localStorage.setItem(BILL_BLOCK_KEY, JSON.stringify(blocks));
  } catch {
    // Private mode / storage disabled — allocation falls back to reserving a
    // fresh block per sale, which still works as long as we are online.
  }
}
function localId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
function sanitizeCustomerId(value) {
  return value?.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "-") || "";
}
function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}
function cleanNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}
function nonNegativeNumber(value) {
  return Math.max(0, cleanNumber(value));
}
function defaultLoanDueDate(startDate) {
  return loanDueDateFrom(startDate);
}
function resolveLoanDueDate(value, remainingAmount, startDate) {
  const clean = cleanText(value);
  if (clean) return clean;
  return Number(remainingAmount || 0) > 0 ? defaultLoanDueDate(startDate) : null;
}
// A due date belongs to the balance it was set for. Once a customer has paid
// everything off, their next loan starts its own clock — carrying the old date
// forward would mark a brand-new loan overdue the day it was given.
function carriedDueDate(existingDueDate, previousRemaining) {
  return nonNegativeNumber(previousRemaining) > 0 ? existingDueDate : null;
}

function locationId(value) {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function queueLocationWrite(batch, location) {
  const cleanLocation = cleanText(location);
  const id = locationId(cleanLocation);
  if (!id) return;
  batch.set(
    doc(db, "locations", id),
    {
      id,
      name: cleanLocation,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}
function getPrice(product, category) {
  const key = String(category || "standard").toLowerCase().replace(/[\s_-]/g, "");
  if (key === "premium") return nonNegativeNumber(product.premiumPrice);
  if (key === "gold" || key === "goldpremium") return nonNegativeNumber(product.goldPrice);
  return nonNegativeNumber(product.standardPrice);
}
function productFromDoc(id, data) {
  // Two creation paths write to the `products` collection: the admin Products
  // form uses `itemQuantity` (+ rich fields like companyName/contactNumber),
  // while the employee Inventory form uses `stock`. Normalize both here so the
  // POS/inventory (which read `stock`) see admin-created products too.
  const stock = data.stock != null ? data.stock : data.itemQuantity;
  return {
    id: String(data.id || id),
    name: String(data.name || data.productName || ""),
    productName: String(data.productName || data.name || ""),
    category: String(data.category || "General"),
    company: String(data.company || data.companyName || ""),
    companyName: String(data.companyName || data.company || ""),
    contact: String(data.contact || data.contactNumber || ""),
    contactNumber: String(data.contactNumber || data.contact || ""),
    flavor: String(data.flavor || ""),
    unit: String(data.unit || "pcs"),
    unitValue: nonNegativeNumber(data.unitValue),
    // Content measure of one primary unit (e.g. a "Bag" holds 25 "kg").
    baseUnit: String(data.baseUnit || ""),
    // Secondary sellable form (the legacy "cotton" slot) — its own label, size
    // and content base so it can be e.g. "Bottle" of "1 liter".
    subUnit: String(data.subUnit || "Cotton"),
    cottonUnitValue: nonNegativeNumber(data.cottonUnitValue),
    cottonBaseUnit: String(data.cottonBaseUnit || ""),
    productType: String(data.productType || "packaged"),
    actualPrice: actualCost(data.actualPrice),
    actualCottonPrice: actualCost(data.actualCottonPrice),
    standardPrice: nonNegativeNumber(data.standardPrice),
    premiumPrice: nonNegativeNumber(data.premiumPrice),
    goldPrice: nonNegativeNumber(data.goldPrice),
    stock: nonNegativeNumber(stock),
    itemQuantity: data.itemQuantity != null ? nonNegativeNumber(data.itemQuantity) : nonNegativeNumber(stock),
    // Cotton (bulk) sub-inventory — a product can be sold per-piece OR per-cotton,
    // each with its own price tiers and quantity (cottonQuantity).
    standardCottonPrice: nonNegativeNumber(data.standardCottonPrice),
    premiumCottonPrice: nonNegativeNumber(data.premiumCottonPrice),
    goldCottonPrice: nonNegativeNumber(data.goldCottonPrice),
    cottonQuantity: nonNegativeNumber(data.cottonQuantity),
    cottonStock: nonNegativeNumber(data.cottonQuantity),
    // Cost history, newest first. Sorted here rather than at each call site so
    // "the purchase rate" is always purchases[0] wherever a product is read.
    purchases: normalizePurchases(data.purchases),
    createdAt: readTimestamp(data.createdAt),
    updatedAt: readTimestamp(data.updatedAt),
    // Must coalesce to null: readTimestamp() yields undefined when the field
    // is absent, and Firestore rejects undefined in a set()/merge write.
    deletedAt: readTimestamp(data.deletedAt) ?? null,
    deletedBy: data.deletedBy || null
  };
}
// Resolve the unit price for a product given a pricing tier (category) and the
// sale kind (piece or cotton). Used by processSale/processReturn.
function priceFor(product, category, kind) {
  const cotton = kind === "cotton";
  if (category === "premium") return nonNegativeNumber(cotton ? product.premiumCottonPrice : product.premiumPrice);
  if (category === "gold" || category === "goldpremium") return nonNegativeNumber(cotton ? product.goldCottonPrice : product.goldPrice);
  return nonNegativeNumber(cotton ? product.standardCottonPrice : product.standardPrice);
}
// Firestore field + in-memory field that hold the quantity for a given kind.
function stockFieldFor(kind) {
  return kind === "cotton" ? "cottonQuantity" : "stock";
}
function stockValueFor(product, kind) {
  return nonNegativeNumber(kind === "cotton" ? product.cottonStock : product.stock);
}
function employeeFromDoc(id, data) {
  return {
    id: String(data.uid || id),
    uid: String(data.uid || id),
    name: String(data.name || ""),
    role: String(data.jobTitle || data.role || ""),
    email: String(data.email || ""),
    phone: String(data.phone || ""),
    status: data.status === "inactive" ? "inactive" : "active",
    createdAt: readTimestamp(data.createdAt),
    updatedAt: readTimestamp(data.updatedAt),
    // Must coalesce to null: readTimestamp() yields undefined when the field
    // is absent, and Firestore rejects undefined in a set()/merge write.
    deletedAt: readTimestamp(data.deletedAt) ?? null,
    deletedBy: data.deletedBy || null
  };
}
function customerFromDoc(id, data) {
  const remainingLoan = nonNegativeNumber(data.remainingLoan);
  return {
    id: String(data.id || id),
    name: String(data.name || ""),
    phone: String(data.phone || ""),
    phone2: String(data.phone2 || ""),
    location: String(data.location || ""),
    totalBills: nonNegativeNumber(data.totalBills),
    totalPaid: nonNegativeNumber(data.totalPaid),
    remainingLoan,
    whatsappReceiptPhone: String(data.whatsappReceiptPhone || ""),
    // F5 — money the store has borrowed FROM this customer (store owes them)
    borrowedBalance: nonNegativeNumber(data.borrowedBalance),
    borrowHistory: Array.isArray(data.borrowHistory) ? data.borrowHistory : [],
    loanDueDate: resolveLoanDueDate(data.loanDueDate, remainingLoan, getLoanCycleStart(data)?.date),
    bills: Array.isArray(data.bills) ? data.bills : [],
    createdAt: readTimestamp(data.createdAt),
    updatedAt: readTimestamp(data.updatedAt),
    // Firestore rejects `undefined` in a set()/merge write, and updateCustomer/
    // addLoan/updateLoan all spread this whole object straight back into one —
    // readTimestamp() returns undefined for the (normal, common) case of a
    // never-deleted customer, so this must coalesce to null, not undefined.
    deletedAt: readTimestamp(data.deletedAt) ?? null,
    deletedBy: data.deletedBy || null
  };
}
// One pre-aggregated sales period (a day, month or year). See the summary
// writes in processSale for why Reports reads these instead of raw receipts.
function salesSummaryFromDoc(id, data) {
  return {
    ...Object.fromEntries(FINANCE_FIELDS.map((key) => [key, cleanNumber(data[key])])),
    period: String(data.period || id),
    revenue: nonNegativeNumber(data.revenue),
    billCount: nonNegativeNumber(data.billCount),
    itemCount: nonNegativeNumber(data.itemCount),
    discountTotal: nonNegativeNumber(data.discountTotal),
    // Money movement for the period, so the dashboard can answer "how much came
    // in as cash vs went out on credit" without scanning receipts.
    cashIn: nonNegativeNumber(data.cashIn),
    onlineIn: nonNegativeNumber(data.onlineIn),
    loanGiven: nonNegativeNumber(data.loanGiven),
    loanRecovered: nonNegativeNumber(data.loanRecovered),
    cashOut: nonNegativeNumber(data.cashOut),
    onlineOut: nonNegativeNumber(data.onlineOut),
    capitalIn: nonNegativeNumber(data.capitalIn)
  };
}

// A row in the store cash book: money the shop SPENDS (type "expense") or the
// owner PUTS IN (type "capital"). Deliberately separate from a receipt's
// `expenses`, which are extra charges billed TO a customer — same word, opposite
// direction of money.
function storeExpenseFromDoc(id, data) {
  return {
    id: String(data.id || id),
    type: data.type === "capital" ? "capital" : "expense",
    date: String(data.date || todayKey()),
    category: String(data.category || "Other"),
    label: String(data.label || ""),
    amount: nonNegativeNumber(data.amount),
    // Which pot it moved: the till or the bank account.
    account: data.account === "online" ? "online" : "cash",
    notes: String(data.notes || ""),
    createdBy: String(data.createdBy || "System"),
    createdAt: readTimestamp(data.createdAt),
    deletedAt: readTimestamp(data.deletedAt) ?? null
  };
}
// ── Store cash ledger ───────────────────────────────────────────────────────
// One document holds the running till and bank balances. Every money movement
// (sale, loan repayment, store expense, capital injection) queues an increment
// against it inside the same batch that records the movement, so the balance
// can never drift from the events that caused it — and it survives offline,
// merging correctly when several devices sync at once.
const LEDGER_DOC = ["ledger", "totals"];
function applyLedgerDelta(batch, { cash = 0, bank = 0 }) {
  if (!cash && !bank) return;
  batch.set(
    doc(db, LEDGER_DOC[0], LEDGER_DOC[1]),
    {
      ...(cash ? { cashBalance: increment(cash) } : {}),
      ...(bank ? { bankBalance: increment(bank) } : {}),
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

// Human label for a tender split, e.g. "Cash + Online", "Half cash half loan".
// Purely for display — the cashPaid/onlinePaid/remaining amounts are the truth.
function describeTenders(cash, online, loan) {
  const parts = [];
  if (cash > 0) parts.push("Cash");
  if (online > 0) parts.push("Online");
  if (loan > 0) parts.push("Loan");
  if (!parts.length) return "cash";
  return parts.join(" + ");
}

// Split a legacy receipt (single `paid` + a `paymentMethod` string) into the
// cash/online buckets the ledger needs. Bills written before the split existed
// carry no breakdown, so their whole paid amount is attributed to the method
// they recorded — defaulting to cash, which is what the POS always used.
function tendersFromDoc(data) {
  const paid = nonNegativeNumber(data.paid);
  if (data.cashPaid != null || data.onlinePaid != null) {
    return { cashPaid: nonNegativeNumber(data.cashPaid), onlinePaid: nonNegativeNumber(data.onlinePaid) };
  }
  const method = String(data.paymentMethod || "cash").toLowerCase();
  const isOnline = method.includes("online") || method.includes("bank") || method.includes("card") || method.includes("easypaisa") || method.includes("jazz");
  return isOnline ? { cashPaid: 0, onlinePaid: paid } : { cashPaid: paid, onlinePaid: 0 };
}

function receiptFromDoc(id, data) {
  const generatedAt = readTimestamp(data.generatedAt) || readTimestamp(data.receiptGeneratedAt) || readTimestamp(data.createdAt);
  return {
    id: String(data.id || id),
    billNumber: data.billNumber ?? null,
    date: String(data.date || todayKey()),
    customerName: String(data.customerName || "Walk-in Customer"),
    customerId: String(data.customerId || "WALK-IN"),
    customerPhone: typeof data.customerPhone === "string" ? data.customerPhone : void 0,
    customerPhone2: String(data.customerPhone2 || ""),
    customerLocation: typeof data.customerLocation === "string" ? data.customerLocation : "",
    subtotal: nonNegativeNumber(data.subtotal ?? data.total),
    discount: nonNegativeNumber(data.discount),
    tax: nonNegativeNumber(data.tax),
    expense: nonNegativeNumber(data.expense),
    expenseLabel: typeof data.expenseLabel === "string" ? data.expenseLabel : "Expenses",
    // Always an array, so the receipt print and the bill editor have one shape
    // to read. Bills written before itemized expenses existed carry only the
    // single `expense`/`expenseLabel` pair, which becomes one row here.
    expenses: Array.isArray(data.expenses) && data.expenses.length
      ? data.expenses.map((entry) => ({
          label: typeof entry?.label === "string" && entry.label ? entry.label : "Expenses",
          amount: nonNegativeNumber(entry?.amount)
        }))
      : nonNegativeNumber(data.expense) > 0
        ? [{ label: typeof data.expenseLabel === "string" && data.expenseLabel ? data.expenseLabel : "Expenses", amount: nonNegativeNumber(data.expense) }]
        : [],
    previousBalance: nonNegativeNumber(data.previousBalance),
    total: nonNegativeNumber(data.total),
    // Bills predating this field get it derived, so sales figures are correct
    // across the whole history without a migration.
    netSubtotal: data.netSubtotal != null
      ? nonNegativeNumber(data.netSubtotal)
      : Math.max(0, nonNegativeNumber(data.total) - nonNegativeNumber(data.previousBalance)),
    paid: nonNegativeNumber(data.paid),
    ...tendersFromDoc(data),
    remaining: nonNegativeNumber(data.remaining),
    change: nonNegativeNumber(data.change),
    paymentMethod: typeof data.paymentMethod === "string" ? data.paymentMethod : "cash",
    finance: data.finance || null,
    whatsappConsentPhone: String(data.whatsappConsentPhone || ""),
    whatsappRequest: data.whatsappRequest || null,
    items: Array.isArray(data.items) ? data.items : [],
    remainingItems: Array.isArray(data.remainingItems) ? data.remainingItems : [],
    transfers: Array.isArray(data.transfers) ? data.transfers : [],
    returnedItems: data.returnedItems && typeof data.returnedItems === "object" ? data.returnedItems : {},
    returnTotal: nonNegativeNumber(data.returnTotal),
    status: typeof data.status === "string" ? data.status : "active",
    borrowDeduction: nonNegativeNumber(data.borrowDeduction),
    borrowedBalanceAfter: nonNegativeNumber(data.borrowedBalanceAfter),
    previousBill: data.previousBill && typeof data.previousBill === "object" ? data.previousBill : null,
    generatedAt,
    receiptGenerated: Boolean(data.receiptGenerated),
    createdAt: readTimestamp(data.createdAt),
    createdBy: typeof data.createdBy === "string" ? data.createdBy : void 0,
    // Tamper-evident trail of every correction made to this bill after it was
    // issued. Kept on the record, deliberately not printed on the receipt.
    edits: Array.isArray(data.edits) ? data.edits : [],
    editedAt: readTimestamp(data.editedAt) ?? null,
    editedBy: data.editedBy || null,
    // Must coalesce to null: readTimestamp() yields undefined when the field
    // is absent, and Firestore rejects undefined in a set()/merge write.
    deletedAt: readTimestamp(data.deletedAt) ?? null,
    deletedBy: data.deletedBy || null
  };
}
function stockHistoryFromDoc(id, data) {
  return {
    id: String(data.id || id),
    productId: String(data.productId || ""),
    productName: String(data.productName || ""),
    type: data.type || "Adjustment",
    quantity: Number(data.quantity || 0),
    date: String(data.date || todayKey()),
    by: String(data.by || "System"),
    receiptId: typeof data.receiptId === "string" ? data.receiptId : void 0,
    createdAt: readTimestamp(data.createdAt)
  };
}
function locationFromDoc(id, data) {
  return {
    id: String(data.id || id),
    name: String(data.name || id),
    updatedAt: readTimestamp(data.updatedAt)
  };
}
// Stable key for a receipt/return line so the same product sold under two
// pricing categories is tracked independently in the returned-quantity ledger.
function returnLineKey(productId, category, kind) {
  return `${productId}|${category || "standard"}|${kind === "cotton" ? "cotton" : "piece"}`;
}
function returnFromDoc(id, data) {
  return {
    id: String(data.id || id),
    receiptId: String(data.receiptId || ""),
    billNumber: data.billNumber ?? null,
    customerId: String(data.customerId || ""),
    customerName: String(data.customerName || ""),
    items: Array.isArray(data.items) ? data.items : [],
    refundTotal: nonNegativeNumber(data.refundTotal),
    loanAdjustment: nonNegativeNumber(data.loanAdjustment),
    cashRefund: nonNegativeNumber(data.cashRefund),
    previousLoan: nonNegativeNumber(data.previousLoan),
    newLoan: nonNegativeNumber(data.newLoan),
    date: String(data.date || todayKey()),
    by: String(data.by || "System"),
    createdAt: readTimestamp(data.createdAt),
    // Must coalesce to null: readTimestamp() yields undefined when the field
    // is absent, and Firestore rejects undefined in a set()/merge write.
    deletedAt: readTimestamp(data.deletedAt) ?? null,
    deletedBy: data.deletedBy || null
  };
}
function cleanCustomerPayload(input = {}, existing = {}) {
  const remainingLoan = nonNegativeNumber(input.remainingLoan ?? existing.remainingLoan);
  return {
    name: cleanText(input.name ?? existing.name),
    phone: cleanText(input.phone ?? existing.phone),
    phone2: cleanText(input.phone2 ?? existing.phone2),
    location: cleanText(input.location ?? existing.location),
    totalBills: nonNegativeNumber(input.totalBills ?? existing.totalBills),
    totalPaid: nonNegativeNumber(input.totalPaid ?? existing.totalPaid),
    remainingLoan,
    borrowedBalance: nonNegativeNumber(input.borrowedBalance ?? existing.borrowedBalance),
    borrowHistory: Array.isArray(input.borrowHistory) ? input.borrowHistory : Array.isArray(existing.borrowHistory) ? existing.borrowHistory : [],
    loanDueDate: resolveLoanDueDate(input.loanDueDate ?? existing.loanDueDate, remainingLoan),
    bills: Array.isArray(input.bills) ? input.bills : Array.isArray(existing.bills) ? existing.bills : []
  };
}
function AppProvider({ children }) {
  const { profile } = useAuth();
  const [language, setLanguageState] = useState(() => {
    return localStorage.getItem("app_language") || i18n.language || "en";
  });
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [firebaseError, setFirebaseError] = useState(
    isFirebaseConfigured ? null : "Firebase is not configured. Add your Vite Firebase env variables to connect Firestore."
  );
  const [isLoading, setIsLoading] = useState(Boolean(db));
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [deletedCustomers, setDeletedCustomers] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [locations, setLocations] = useState([]);
  const [storeInfo, setStoreInfo] = useState(() => ({ ...DEFAULT_STORE_INFO, ...loadShopBranding(localStorage, firebaseConfig.projectId) }));
  const [printerSettings, setPrinterSettings] = useState(DEFAULT_PRINTER_SETTINGS);
  const [receipts, setReceipts] = useState([]);
  // Just the current calendar month's bills. The dashboards only ever ask
  // about today and month-to-date, and answering that from the full
  // limit(500) window meant a cashier paid ~500 reads to see one number.
  const [receiptsMonth, setReceiptsMonth] = useState([]);
  const [returns, setReturns] = useState([]);
  const [stockHistory, setStockHistory] = useState([]);
  // Soft-deleted records, split out of the same snapshots that feed the active
  // lists so the Recycle Bin costs no additional Firestore reads.
  const [deletedProducts, setDeletedProducts] = useState([]);
  const [deletedEmployees, setDeletedEmployees] = useState([]);
  const [deletedReceipts, setDeletedReceipts] = useState([]);
  const [storeExpenses, setStoreExpenses] = useState([]);
  // Running till / bank balance, mirrored from the single ledger document.
  const [ledger, setLedger] = useState({ cashBalance: 0, bankBalance: 0 });
  const [salesDaily, setSalesDaily] = useState([]);
  const [salesMonthly, setSalesMonthly] = useState([]);
  const [salesYearly, setSalesYearly] = useState([]);
  // Location ids already present/written this session — guards the legacy
  // location backfill so it writes each missing location at most once instead of
  // re-writing every customer's location on every customers snapshot.
  const ensuredLocationsRef = useRef(new Set());
  // Ref-counted lazy subscriptions for large append-only collections.
  const lazyRegistryRef = useRef({});
  // Guards against firing several overlapping bill-block reservations.
  const reservingBillBlockRef = useRef(false);
  // Reserve the next contiguous run of bill numbers by bumping the shared
  // counter past them in one atomic step, so no other device can hand out the
  // same run. See allocateBillNumber() for why numbering works this way.
  const reserveBillBlock = useCallback(() => {
    const counterRef = doc(db, "counters", "store");
    return runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const last = snap.exists() ? Number(snap.data().lastBillNumber || BILL_NUMBER_SEED) : BILL_NUMBER_SEED;
      const end = last + BILL_BLOCK_SIZE;
      tx.set(counterRef, { lastBillNumber: end, updatedAt: serverTimestamp() }, { merge: true });
      return { next: last + 1, end };
    });
  }, []);
  // Keep a spare block in reserve at all times while online, so losing the
  // connection is a non-event regardless of how spent the current block was.
  // Called after every sale, on startup, and again the moment connectivity
  // returns. Failure is deliberately silent — it simply retries next time.
  const ensureBillBlocks = useCallback(async () => {
    if (!db || !navigator.onLine || reservingBillBlockRef.current) return;
    reservingBillBlockRef.current = true;
    try {
      while (readBillBlocks().length < BILL_BLOCK_MIN_BLOCKS) {
        const block = await reserveBillBlock();
        writeBillBlocks([...readBillBlocks(), block]);
      }
    } catch {
      // Offline or a transient failure; the existing blocks still cover sales.
    } finally {
      reservingBillBlockRef.current = false;
    }
  }, [reserveBillBlock]);
  const [pendingSync, setPendingSync] = useState(0);
  const [toasts, setToasts] = useState([]);
  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);
  const showToast = useCallback(
    (message, type = "success") => {
      const id = localId("toast");
      setToasts((prev) => [...prev, { id, message, type }].slice(-4));
      window.setTimeout(() => dismissToast(id), 3500);
    },
    [dismissToast]
  );
  const showSuccess = useCallback((message) => showToast(message, "success"), [showToast]);
  const showError = useCallback((message) => showToast(message, "error"), [showToast]);
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setPendingSync(0);
      // Refill the bill-number buffer the moment we are back, so the next
      // outage starts from a full reserve rather than whatever survived.
      ensureBillBlocks();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [ensureBillBlocks]);
  // Warm the buffer on startup so a device that has been offline since its
  // last session is ready to bill before the connection is needed.
  useEffect(() => {
    ensureBillBlocks();
  }, [ensureBillBlocks]);
  useEffect(() => {
    document.documentElement.dir = language === "ur" ? "rtl" : "ltr";
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    const handleLanguageChanged = (lng) => setLanguageState(lng);
    i18n.on("languageChanged", handleLanguageChanged);
    return () => i18n.off("languageChanged", handleLanguageChanged);
  }, []);
  useEffect(() => {
    const name = shopName(storeInfo.name);
    document.title = `${name} POS`;
    applyShopTheme(document, storeInfo.themeColor);
    const appTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appTitle) appTitle.content = name;
    cacheShopBranding(localStorage, firebaseConfig.projectId, storeInfo);
  }, [storeInfo]);
  useEffect(() => {
    if (!db || !profile?.uid) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setFirebaseError(null);
    const handleError = (error) => {
      setFirebaseError(error.message);
      setIsLoading(false);
    };
    const unsubProducts = onSnapshot(
      query(collection(db, "products"), orderBy("name", "asc")),
      (snapshot) => {
        // Backfill a real `stock` field for admin-created products (which only
        // have `itemQuantity`) so POS sale/return increments operate on an
        // existing field instead of clamping a missing one to 0.
        const migrationBatch = writeBatch(db);
        let hasMigration = false;
        const nextProducts = snapshot.docs.map((item) => {
          const data = item.data();
          if (data.stock == null && data.itemQuantity != null) {
            migrationBatch.set(
              doc(db, "products", item.id),
              { stock: nonNegativeNumber(data.itemQuantity), updatedAt: serverTimestamp() },
              { merge: true }
            );
            hasMigration = true;
          }
          return productFromDoc(item.id, data);
        });
        // Split rather than query: both halves come from the one snapshot we
        // already pay for, so the Recycle Bin costs no extra reads.
        setProducts(nextProducts.filter((product) => !product.deletedAt));
        setDeletedProducts(nextProducts.filter((product) => product.deletedAt));
        if (hasMigration) migrationBatch.commit().catch(handleError);
        setIsLoading(false);
      },
      handleError
    );
    const unsubEmployees = onSnapshot(
      query(collection(db, "employees"), orderBy("name", "asc")),
      (snapshot) => {
        const next = snapshot.docs.map((item) => employeeFromDoc(item.id, item.data()));
        setEmployees(next.filter((employee) => !employee.deletedAt));
        setDeletedEmployees(next.filter((employee) => employee.deletedAt));
      },
      handleError
    );
    const unsubCustomers = onSnapshot(
      query(collection(db, "customers"), orderBy("name", "asc")),
      (snapshot) => {
        const migrationBatch = writeBatch(db);
        let hasMigration = false;
        const nextCustomers = snapshot.docs.map((item) => {
          const data = item.data();
          const customer = customerFromDoc(item.id, data);

          if (customer.remainingLoan > 0 && !cleanText(data.loanDueDate)) {
            migrationBatch.set(
              doc(db, "customers", item.id),
              {
                loanDueDate: customer.loanDueDate,
                updatedAt: serverTimestamp()
              },
              { merge: true }
            );
            hasMigration = true;
          }

          // One-time backfill: only write a location doc the first time we see
          // an id this session. Without this guard every customer change rewrote
          // every location (fresh updatedAt), which re-triggered the locations
          // listener and burned reads in a loop.
          const locId = locationId(cleanText(data.location));
          if (locId && !ensuredLocationsRef.current.has(locId)) {
            ensuredLocationsRef.current.add(locId);
            queueLocationWrite(migrationBatch, data.location);
            hasMigration = true;
          }

          return customer;
        });

        // Soft-deleted customers (deletedAt set) are kept out of the active
        // list everywhere in the app and surfaced only in the admin "Deleted
        // Customers" trash view — split from the one shared snapshot instead
        // of running a second listener/query, so this costs zero extra reads.
        setCustomers(nextCustomers.filter((customer) => !customer.deletedAt));
        setDeletedCustomers(nextCustomers.filter((customer) => customer.deletedAt));
        if (hasMigration) migrationBatch.commit().catch(handleError);
      },
      handleError
    );
    const unsubLocations = onSnapshot(
      query(collection(db, "locations"), orderBy("name", "asc")),
      (snapshot) => {
        // Remember every known location so the customers backfill never rewrites
        // one that already exists.
        snapshot.docs.forEach((item) => ensuredLocationsRef.current.add(item.id));
        setLocations(snapshot.docs.map((item) => locationFromDoc(item.id, item.data())));
      },
      handleError
    );
    // NOTE: receipts / returns / stockHistory are large append-only collections
    // that only a handful of report/history screens read. They are NOT loaded
    // here — each screen lazily subscribes via useLiveCollection() so a cashier
    // on the POS never pays thousands of reads for data they never open.
    const unsubSettings = onSnapshot(
      doc(db, "settings", "store"),
      (snapshot) => {
        if (!snapshot.exists()) return;
        const data = snapshot.data();
        if (data.storeInfo) setStoreInfo({ ...DEFAULT_STORE_INFO, ...data.storeInfo, name: shopName(data.storeInfo.name), themeColor: shopTheme(data.storeInfo.themeColor) });
        if (data.printerSettings) {
          setPrinterSettings({ ...DEFAULT_PRINTER_SETTINGS, ...data.printerSettings });
        }
      },
      handleError
    );
    // Single document, so this listener is effectively free and always-on —
    // the till balance is wanted on the dashboard and on the expenses screen.
    const unsubLedger = onSnapshot(
      doc(db, "ledger", "totals"),
      (snapshot) => {
        const data = snapshot.data() || {};
        setLedger({
          // Balances can legitimately go negative (spending past the till), so
          // these are NOT clamped the way stock and prices are.
          cashBalance: Number(data.cashBalance) || 0,
          bankBalance: Number(data.bankBalance) || 0
        });
      },
      handleError
    );
    return () => {
      unsubProducts();
      unsubEmployees();
      unsubCustomers();
      unsubLocations();
      unsubSettings();
      unsubLedger();
    };
  }, [profile?.uid]);

  // ── Lazy, ref-counted subscriptions ──────────────────────────────────────
  // One shared listener per collection, opened on first consumer and torn down
  // when the last consumer unmounts. Screens opt in with useLiveCollection().
  const lazyConfig = useMemo(
    () => ({
      receipts: {
        build: () => query(collection(db, "receipts"), orderBy("createdAt", "desc"), limit(500)),
        set: (rows) => {
          setReceipts(rows.filter((receipt) => !receipt.deletedAt));
          setDeletedReceipts(rows.filter((receipt) => receipt.deletedAt));
        },
        map: (item) => receiptFromDoc(item.id, item.data())
      },
      // The dashboards' window: this calendar month only. Filtering and ordering
      // on the same field needs no composite index.
      //
      // Descending, not ascending: if a month ever exceeds the cap, the days
      // that fall off must be the OLDEST ones. An ascending query would drop
      // the newest — i.e. today — and "Today's Sale" would quietly read zero.
      // The cap itself is headroom for ~26 bills a day; a shop past that was
      // already being truncated by the old limit(500) window this replaces.
      receiptsMonth: {
        periodKey: monthStartKey,
        build: () => query(
          collection(db, "receipts"),
          where("date", ">=", monthStartKey()),
          orderBy("date", "desc"),
          limit(800)
        ),
        set: (rows) => setReceiptsMonth(rows.filter((receipt) => !receipt.deletedAt)),
        map: (item) => receiptFromDoc(item.id, item.data())
      },
      returns: {
        // Returns have no delete action in the UI; the filter is defensive so a
        // record soft-deleted elsewhere can't reappear in the returns list.
        build: () => query(collection(db, "returns"), orderBy("createdAt", "desc"), limit(300)),
        set: (rows) => setReturns(rows.filter((entry) => !entry.deletedAt)),
        map: (item) => returnFromDoc(item.id, item.data())
      },
      stockHistory: {
        build: () => query(collection(db, "stockHistory"), orderBy("createdAt", "desc"), limit(300)),
        set: setStockHistory,
        map: (item) => stockHistoryFromDoc(item.id, item.data())
      },
      // Tiny pre-aggregated period totals for Reports. The limits are padded
      // past what each chart shows (7 days / 12 months / 5 years) so periods
      // with no sales — which write no document at all — can't push a period
      // that does have sales out of range.
      salesDaily: {
        build: () => query(collection(db, "salesDaily"), orderBy("period", "desc"), limit(62)),
        set: setSalesDaily,
        map: (item) => salesSummaryFromDoc(item.id, item.data())
      },
      salesMonthly: {
        build: () => query(collection(db, "salesMonthly"), orderBy("period", "desc"), limit(18)),
        set: setSalesMonthly,
        map: (item) => salesSummaryFromDoc(item.id, item.data())
      },
      salesYearly: {
        build: () => query(collection(db, "salesYearly"), orderBy("period", "desc"), limit(8)),
        set: setSalesYearly,
        map: (item) => salesSummaryFromDoc(item.id, item.data())
      },
      storeExpenses: {
        build: () => query(collection(db, "storeExpenses"), orderBy("createdAt", "desc"), limit(500)),
        set: (rows) => setStoreExpenses(rows.filter((row) => !row.deletedAt)),
        map: (item) => storeExpenseFromDoc(item.id, item.data())
      }
    }),
    []
  );

  const acquireCollection = useCallback(
    (name) => {
      const cfg = db && lazyConfig[name];
      if (!cfg) return () => {};
      const registry = lazyRegistryRef.current;
      const entry = registry[name] || (registry[name] = { count: 0, unsub: null, idleTimer: null });
      entry.count += 1;
      // A listener still inside its idle window is reused as-is: the snapshot
      // never dropped, so re-opening the screen costs nothing.
      if (entry.idleTimer) {
        window.clearTimeout(entry.idleTimer);
        entry.idleTimer = null;
      }
      if (!entry.unsub) {
        entry.period = cfg.periodKey ? cfg.periodKey() : null;
        entry.unsub = onSnapshot(
          cfg.build(),
          (snapshot) => cfg.set(snapshot.docs.map(cfg.map)),
          (error) => setFirebaseError(error.message)
        );
      }
      return () => {
        entry.count -= 1;
        if (entry.count > 0) return;
        entry.count = 0;
        // Don't detach the moment the screen unmounts. A cashier bounces
        // Dashboard → POS → Receipts → Dashboard dozens of times a shift, and
        // every re-attach risks Firestore re-sending the whole result set
        // (a resume token is only good while the query target is still live).
        // Holding the listener for a few minutes turns that into one read.
        if (entry.idleTimer) window.clearTimeout(entry.idleTimer);
        entry.idleTimer = window.setTimeout(() => {
          entry.idleTimer = null;
          if (entry.count > 0) return;
          entry.unsub?.();
          entry.unsub = null;
        }, LAZY_LISTENER_IDLE_MS);
      };
    },
    [lazyConfig]
  );
  // A till left sitting on the dashboard across midnight on the 1st would keep
  // listening to last month's window, and "Today's Sale" would read zero for a
  // day. One cheap timer re-points period-scoped listeners when — and only
  // when — the period they were built for has actually rolled over.
  useEffect(() => {
    const interval = window.setInterval(() => {
      Object.entries(lazyRegistryRef.current).forEach(([name, entry]) => {
        const cfg = lazyConfig[name];
        if (!cfg?.periodKey || !entry.unsub) return;
        const period = cfg.periodKey();
        if (entry.period === period) return;
        entry.period = period;
        entry.unsub();
        entry.unsub = onSnapshot(
          cfg.build(),
          (snapshot) => cfg.set(snapshot.docs.map(cfg.map)),
          (error) => setFirebaseError(error.message)
        );
      });
    }, 60 * 1000);
    return () => window.clearInterval(interval);
  }, [lazyConfig]);

  const notePendingWrite = () => {
    if (!navigator.onLine) setPendingSync((count) => count + 1);
  };
  const currentActor = () => profile?.name || profile?.email || "System";
  // ── Soft delete ──────────────────────────────────────────────────────────
  // Nothing in this app is removed from Firestore by a user action. A delete
  // stamps deletedAt/deletedBy; the record drops out of every list but stays
  // restorable, and the Apps Script archive copies it to the Google Sheet and
  // only then permanently removes it after 60 days.
  //
  // One shared pair of helpers rather than a bespoke implementation per
  // collection: the shape of these two fields is what every list filter, the
  // Recycle Bin and the sheet archive all key off, so it must not drift.
  const softDelete = async (collectionName, id) => {
    if (!db) return;
    await updateDoc(doc(db, collectionName, id), {
      deletedAt: serverTimestamp(),
      deletedBy: currentActor(),
      updatedAt: serverTimestamp()
    });
    notePendingWrite();
  };
  const restoreRecord = async (collectionName, id) => {
    if (!db) return;
    await updateDoc(doc(db, collectionName, id), {
      deletedAt: null,
      deletedBy: null,
      updatedAt: serverTimestamp()
    });
    notePendingWrite();
  };
  // Allocate the next human-friendly sequential bill number. Numbering starts
  // at 1001 for readability.
  //
  // This previously allocated inside runTransaction() on every sale, which
  // made checkout impossible offline: Firestore transactions need a live
  // server round-trip and cannot be queued, so processSale died here before
  // reaching the batch write that would have synced fine on reconnect.
  //
  // Instead each device reserves a BLOCK of numbers while it is online and
  // draws from that block locally. Numbers stay globally unique because every
  // block still comes from the same atomic counter — only the reservation
  // needs the network, and it happens ~once per 100 sales rather than once
  // per sale. A block is topped up early (in the background) so a device that
  // loses connectivity mid-day still has numbers in hand.
  const allocateBillNumber = async () => {
    if (!db) {
      const last = Number(localStorage.getItem("local_bill_number") || BILL_NUMBER_SEED);
      const next = last + 1;
      localStorage.setItem("local_bill_number", String(next));
      return next;
    }

    let blocks = readBillBlocks();
    // Empty only on this device's very first sale, or after the whole reserve
    // (100–200 numbers) has been spent without ever regaining connectivity.
    // This is the one path that still genuinely needs the network.
    if (blocks.length === 0) {
      try {
        blocks = [await reserveBillBlock()];
      } catch {
        throw new Error(
          "Bill numbers have run out while offline. Connect to the internet once to reserve more, then continue billing."
        );
      }
    }

    const billNumber = blocks[0].next;
    // Read-modify-write with no await in between, so it is atomic within this
    // tab. Two tabs on the SAME device checking out in the same instant could
    // still collide; that window is sub-millisecond and the trade is worth it
    // against checkout failing outright whenever the connection drops.
    blocks[0] = { next: billNumber + 1, end: blocks[0].end };
    if (blocks[0].next > blocks[0].end) blocks.shift();
    writeBillBlocks(blocks);

    ensureBillBlocks();
    return billNumber;
  };
  const setLanguage = (lang) => {
    i18n.changeLanguage(lang);
    localStorage.setItem("app_language", lang);
    setLanguageState(lang);
  };
  // Legacy helper for screens that still call t("someKey") instead of the
  // namespaced react-i18next pattern (t("namespace:someKey")). It searches
  // every loaded translation namespace for a matching key. New code (e.g.
  // the Product module) should use useTranslation()/t("products:key") directly.
  const t = (key, params) => {
    for (const ns of i18n.options.ns || []) {
      const value = i18n.getResource(language, ns, key);
      if (value !== void 0) {
        if (params && typeof value === "string") {
          return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) =>
            params[name] != null ? String(params[name]) : `{{${name}}}`
          );
        }
        return value;
      }
    }
    return key;
  };
  const addProduct = async (input) => {
    const cleanInput = {
      ...(Object.hasOwn(input, "actualPrice") ? { actualPrice: actualCost(input.actualPrice) } : {}),
      ...(Object.hasOwn(input, "actualCottonPrice") ? { actualCottonPrice: actualCost(input.actualCottonPrice) } : {}),
      name: input.name.trim(),
      category: cleanText(input.category) || "General",
      company: cleanText(input.company),
      contact: cleanText(input.contact),
      unit: cleanText(input.unit) || "pcs",
      productType: cleanText(input.productType) || "packaged",
      standardPrice: nonNegativeNumber(input.standardPrice),
      premiumPrice: nonNegativeNumber(input.premiumPrice),
      goldPrice: nonNegativeNumber(input.goldPrice),
      stock: nonNegativeNumber(input.stock)
    };
    if (!db) {
      const product2 = { id: localId("product"), ...cleanInput };
      setProducts((prev) => [...prev, product2].sort((a, b) => a.name.localeCompare(b.name)));
      if (cleanInput.stock !== 0) {
        setStockHistory((prev) => [
          {
            id: localId("stock"),
            productId: product2.id,
            productName: product2.name,
            type: "Initial Stock",
            quantity: cleanInput.stock,
            date: todayKey(),
            by: currentActor()
          },
          ...prev
        ]);
      }
      return;
    }
    const productRef = doc(collection(db, "products"));
    const batch = writeBatch(db);
    const product = { id: productRef.id, ...cleanInput };
    batch.set(productRef, { ...product, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    if (cleanInput.stock !== 0) {
      const historyRef = doc(collection(db, "stockHistory"));
      batch.set(historyRef, {
        id: historyRef.id,
        productId: productRef.id,
        productName: cleanInput.name,
        type: "Initial Stock",
        quantity: cleanInput.stock,
        date: todayKey(),
        by: currentActor(),
        createdAt: serverTimestamp()
      });
    }
    await batch.commit();
    notePendingWrite();
  };
  const updateProduct = async (id, input) => {
    const current = products.find((product) => product.id === id);
    const cleanInput = {
      ...(Object.hasOwn(input, "actualPrice") ? { actualPrice: actualCost(input.actualPrice) } : {}),
      ...(Object.hasOwn(input, "actualCottonPrice") ? { actualCottonPrice: actualCost(input.actualCottonPrice) } : {}),
      name: input.name.trim(),
      category: cleanText(input.category) || "General",
      company: cleanText(input.company),
      contact: cleanText(input.contact),
      unit: cleanText(input.unit) || "pcs",
      productType: cleanText(input.productType) || "packaged",
      standardPrice: nonNegativeNumber(input.standardPrice),
      premiumPrice: nonNegativeNumber(input.premiumPrice),
      goldPrice: nonNegativeNumber(input.goldPrice),
      stock: nonNegativeNumber(input.stock)
    };
    const stockDelta = current ? cleanInput.stock - current.stock : 0;
    if (!db) {
      setProducts(
        (prev) => prev.map((product) => product.id === id ? { ...product, ...cleanInput } : product).sort((a, b) => a.name.localeCompare(b.name))
      );
      if (stockDelta !== 0) {
        setStockHistory((prev) => [
          {
            id: localId("stock"),
            productId: id,
            productName: cleanInput.name,
            type: stockDelta > 0 ? "Restock" : "Adjustment",
            quantity: stockDelta,
            date: todayKey(),
            by: currentActor()
          },
          ...prev
        ]);
      }
      return;
    }
    const batch = writeBatch(db);
    batch.update(doc(db, "products", id), { ...cleanInput, updatedAt: serverTimestamp() });
    if (stockDelta !== 0) {
      const historyRef = doc(collection(db, "stockHistory"));
      batch.set(historyRef, {
        id: historyRef.id,
        productId: id,
        productName: cleanInput.name,
        type: stockDelta > 0 ? "Restock" : "Adjustment",
        quantity: stockDelta,
        date: todayKey(),
        by: currentActor(),
        createdAt: serverTimestamp()
      });
    }
    await batch.commit();
    notePendingWrite();
  };
  const deleteProduct = async (id) => {
    const current = products.find((product) => product.id === id);
    if (!db) {
      setProducts((prev) => prev.filter((product) => product.id !== id));
      if (current) {
        setStockHistory((prev) => [
          {
            id: localId("stock"),
            productId: id,
            productName: current.name,
            type: "Deleted",
            quantity: 0,
            date: todayKey(),
            by: currentActor()
          },
          ...prev
        ]);
      }
      return;
    }
    const batch = writeBatch(db);
    batch.update(doc(db, "products", id), {
      deletedAt: serverTimestamp(),
      deletedBy: currentActor(),
      updatedAt: serverTimestamp()
    });
    if (current) {
      const historyRef = doc(collection(db, "stockHistory"));
      batch.set(historyRef, {
        id: historyRef.id,
        productId: id,
        productName: current.name,
        type: "Deleted",
        quantity: 0,
        date: todayKey(),
        by: currentActor(),
        createdAt: serverTimestamp()
      });
    }
    await batch.commit();
    notePendingWrite();
  };
  // Set only the per-unit rate (PKR per Kg / Liter / …) on a product.
  //
  // The POS popup calls this when a cashier types a rate for a product that
  // has none, so it is remembered for next time. Deliberately not routed
  // through updateProduct(): that expects the whole product, rewrites stock
  // from its input, and logs a stock-history entry — all wrong for a price fix.
  // `category` is the pricing tier the rate was typed against — writing a
  // Premium rate into standardPrice would silently re-price every standard
  // sale of that product.
  const setProductUnitPrice = async (id, price, category = "standard") => {
    const amount = nonNegativeNumber(price);
    if (!db || amount <= 0) return;
    const field =
      category === "premium" ? "premiumPrice" :
      category === "gold" ? "goldPrice" :
      "standardPrice";
    await updateDoc(doc(db, "products", id), {
      [field]: amount,
      updatedAt: serverTimestamp()
    });
    notePendingWrite();
  };
  const updateProductPrices = async (id, values) => {
    const prices = validateProductPrices(values);
    if (!db) {
      setProducts((prev) => prev.map((product) => product.id === id ? { ...product, ...prices } : product));
      return;
    }
    await updateDoc(doc(db, "products", id), { ...prices, updatedAt: serverTimestamp() });
    notePendingWrite();
  };
  // Append one purchase (cost) entry to a product's history.
  //
  // arrayUnion rather than read-modify-write: the till and the admin screen can
  // both be open, and a plain overwrite would silently drop whichever entry
  // lost the race. Each entry carries its own id, so arrayUnion never collapses
  // two genuinely different purchases that happen to share a rate and date.
  //
  // Deliberately not routed through updateProduct(), for the same reason
  // setProductUnitPrice isn't: that path rewrites stock from its input and logs
  // a stock-history row, neither of which belongs to recording a cost.
  const addProductPurchase = async (id, { rate, date, unit, note } = {}) => {
    const problem = validatePurchase({ rate, date });
    if (problem) throw new Error(problem);
    const entry = makePurchaseEntry({ rate, date, unit, note, by: currentActor() });

    if (!db) {
      setProducts((prev) =>
        prev.map((product) =>
          product.id === id
            ? { ...product, purchases: normalizePurchases([...(product.purchases || []), entry]) }
            : product
        )
      );
      return entry;
    }

    await updateDoc(doc(db, "products", id), {
      purchases: arrayUnion(entry),
      updatedAt: serverTimestamp()
    });
    notePendingWrite();
    return entry;
  };
  // Correcting or deleting an entry has to read the list first, so both go
  // through a transaction rather than a plain write: a cost recorded at another
  // till between the read and the write would otherwise be erased by it.
  const editProductPurchase = async (productId, entryId, patch) => {
    const problem = validatePurchase(patch);
    if (problem) throw new Error(problem);

    if (!db) {
      setProducts((prev) =>
        prev.map((product) =>
          product.id === productId
            ? { ...product, purchases: updatePurchase(product.purchases, entryId, patch) }
            : product
        )
      );
      return;
    }

    const ref = doc(db, "products", productId);
    await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists()) throw new Error("Product not found.");
      tx.update(ref, {
        purchases: updatePurchase(snapshot.data().purchases, entryId, patch),
        updatedAt: serverTimestamp()
      });
    });
    notePendingWrite();
  };

  const deleteProductPurchase = async (productId, entryId) => {
    if (!db) {
      setProducts((prev) =>
        prev.map((product) =>
          product.id === productId
            ? { ...product, purchases: removePurchase(product.purchases, entryId) }
            : product
        )
      );
      return;
    }

    const ref = doc(db, "products", productId);
    await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists()) throw new Error("Product not found.");
      tx.update(ref, {
        purchases: removePurchase(snapshot.data().purchases, entryId),
        updatedAt: serverTimestamp()
      });
    });
    notePendingWrite();
  };
  const restockProduct = async (id, quantity) => {
    const amount = nonNegativeNumber(quantity);
    if (amount <= 0) throw new Error("Enter a restock quantity greater than zero.");

    const current = products.find((product) => product.id === id);
    if (!current) throw new Error("Select a valid product to restock.");

    if (!db) {
      setProducts((prev) =>
        prev
          .map((product) => (product.id === id ? { ...product, stock: product.stock + amount } : product))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      setStockHistory((prev) => [
        {
          id: localId("stock"),
          productId: id,
          productName: current.name,
          type: "Restock",
          quantity: amount,
          date: todayKey(),
          by: currentActor()
        },
        ...prev
      ]);
      return;
    }

    const batch = writeBatch(db);
    batch.update(doc(db, "products", id), {
      stock: increment(amount),
      updatedAt: serverTimestamp()
    });
    const historyRef = doc(collection(db, "stockHistory"));
    batch.set(historyRef, {
      id: historyRef.id,
      productId: id,
      productName: current.name,
      type: "Restock",
      quantity: amount,
      date: todayKey(),
      by: currentActor(),
      createdAt: serverTimestamp()
    });
    await batch.commit();
    notePendingWrite();
  };
  const addEmployee = async (input) => {
    const cleanInput = {
      name: input.name.trim(),
      jobTitle: input.role.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      status: input.status
    };
    const password = cleanText(input.password);
    if (!cleanInput.name) throw new Error("Employee name is required.");
    if (!cleanInput.jobTitle) throw new Error("Employee role is required.");
    if (!cleanInput.email) throw new Error("Employee email is required.");
    if (!password) throw new Error("Employee password is required.");
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");

    if (!db) {
      const localUid = localId("employee");
      setEmployees((prev) =>
        [...prev, { id: localUid, uid: localUid, name: cleanInput.name, role: cleanInput.jobTitle, email: cleanInput.email, phone: cleanInput.phone, status: cleanInput.status }].sort(
          (a, b) => a.name.localeCompare(b.name)
        )
      );
      return { uid: localUid };
    }

    let uid;
    try {
      uid = await createEmployeeAuthAccount(cleanInput.email, password);
    } catch (error) {
      throw new Error(mapAuthError(error));
    }

  await saveEmployeeProfile(uid, { ...cleanInput, password });

    notePendingWrite();
    return { uid };
  };
  const updateEmployee = async (id, input) => {
    const cleanInput = {
      name: input.name.trim(),
      jobTitle: input.role.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      status: input.status
    };
    if (!cleanInput.name) throw new Error("Employee name is required.");
    if (!cleanInput.jobTitle) throw new Error("Employee role is required.");
    if (!cleanInput.email) throw new Error("Employee email is required.");
    if (!db) {
      setEmployees(
        (prev) =>
          prev
            .map((employee) =>
              employee.id === id
                ? { ...employee, name: cleanInput.name, role: cleanInput.jobTitle, email: cleanInput.email, phone: cleanInput.phone, status: cleanInput.status }
                : employee
            )
            .sort((a, b) => a.name.localeCompare(b.name))
      );
      return;
    }
    await updateDoc(doc(db, "employees", id), {
      name: cleanInput.name,
      jobTitle: cleanInput.jobTitle,
      email: cleanInput.email,
      phone: cleanInput.phone,
      status: cleanInput.status,
      role: "employee",
      updatedAt: serverTimestamp()
    });
    notePendingWrite();
  };

const updateEmployeePassword = async (id, newPassword, currentPasswordOverride = null) => {
  const cleanPassword = cleanText(newPassword);
  if (!cleanPassword) throw new Error("Employee password is required.");
  if (cleanPassword.length < 6) throw new Error("Password must be at least 6 characters.");
  if (!db) return;
 
  try {
    await updateEmployeeAuthPassword(id, cleanPassword, currentPasswordOverride || null);
  } catch (error) {
    // Re-throw sentinel errors as-is so the UI can handle them
    if (error.message === "NO_STORED_PASSWORD" || error.message === "WRONG_CURRENT_PASSWORD") {
      throw error;
    }
    throw new Error(error.message);
  }
  notePendingWrite();
};

  const deleteEmployee = async (id) => {
    if (!db) {
      setEmployees((prev) => prev.filter((employee) => employee.id !== id));
      return;
    }
    // Soft delete leaves the profile document in place, so the login must be
    // blocked explicitly — resolveUserRole() rejects any profile with
    // deletedAt set. Their Firebase Auth account still exists (revoking it
    // needs a Cloud Function, which Spark rules out), but it can't get a role.
    await softDelete("employees", id);
  };
  const addCustomer = async (input) => {
    const generatedId = db ? doc(collection(db, "customers")).id : localId("customer").toUpperCase();
    const customerId = sanitizeCustomerId(input.id) || generatedId;
    const cleanInput = cleanCustomerPayload(input);
    if (!cleanInput.name) throw new Error("Customer name is required.");

    const customer = { id: customerId, ...cleanInput };
    if (!db) {
      setCustomers((prev) => [...prev, customer].sort((a, b) => a.name.localeCompare(b.name)));
      return customer;
    }

    const batch = writeBatch(db);
    batch.set(doc(db, "customers", customerId), {
      ...customer,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    queueLocationWrite(batch, cleanInput.location);
    await batch.commit();
    notePendingWrite();
    return customer;
  };
  const updateCustomer = async (id, input) => {
    const current = customers.find((customer) => customer.id === id);
    if (!current) throw new Error("Customer record was not found.");

    const cleanInput = cleanCustomerPayload(input, current);
    if (!cleanInput.name) throw new Error("Customer name is required.");

    const customer = { ...current, ...cleanInput };
    if (!db) {
      setCustomers((prev) =>
        prev.map((item) => (item.id === id ? customer : item)).sort((a, b) => a.name.localeCompare(b.name))
      );
      return customer;
    }

    const batch = writeBatch(db);
    batch.set(
      doc(db, "customers", id),
      {
        ...customer,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    queueLocationWrite(batch, cleanInput.location);
    await batch.commit();
    notePendingWrite();
    return customer;
  };
  const addLoan = async (input) => {
    const existingId = sanitizeCustomerId(input.id);
    const current = existingId ? customers.find((customer) => customer.id.toUpperCase() === existingId) : null;
    const amount = Number(input.amount ?? input.remainingLoan) || 0;
    if (amount <= 0) throw new Error("Loan amount must be greater than zero.");

    const generatedId = db ? doc(collection(db, "customers")).id : localId("customer").toUpperCase();
    const customerId = current?.id || existingId || generatedId;
    const dueDate = resolveLoanDueDate(
      input.loanDueDate ?? carriedDueDate(current?.loanDueDate, current?.remainingLoan),
      amount
    );
    const loanEntry = {
      id: localId("loan"),
      date: todayKey(),
      total: amount,
      paid: 0,
      remaining: amount,
      loanDueDate: dueDate,
      type: "Manual Loan",
      items: []
    };
    const cleanInput = cleanCustomerPayload(
      {
        ...input,
        remainingLoan: (current?.remainingLoan || 0) + amount,
        loanDueDate: dueDate,
        bills: [loanEntry, ...(current?.bills || [])]
      },
      current || {}
    );
    if (!cleanInput.name) throw new Error("Customer name is required.");

    const customer = { id: customerId, ...cleanInput };
    if (!db) {
      setCustomers((prev) => {
        const found = prev.some((item) => item.id === customerId);
        const next = found ? prev.map((item) => (item.id === customerId ? customer : item)) : [...prev, customer];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      return customer;
    }

    const batch = writeBatch(db);
    const customerPayload = {
      ...customer,
      updatedAt: serverTimestamp()
    };
    if (!current) customerPayload.createdAt = serverTimestamp();
    batch.set(doc(db, "customers", customerId), customerPayload, { merge: true });
    queueLocationWrite(batch, cleanInput.location);
    await batch.commit();
    notePendingWrite();
    return customer;
  };
  const updateLoan = async (id, input) => {
    const current = customers.find((customer) => customer.id === id);
    if (!current) throw new Error("Loan customer was not found.");

    const remainingLoan = Number(input.remainingLoan ?? input.amount) || 0;
    const cleanInput = cleanCustomerPayload({ ...input, remainingLoan }, current);
    if (!cleanInput.name) throw new Error("Customer name is required.");
    if (cleanInput.remainingLoan > 0 && !cleanInput.loanDueDate) {
      cleanInput.loanDueDate = defaultLoanDueDate();
    }

    const customer = { ...current, ...cleanInput };
    if (!db) {
      setCustomers((prev) =>
        prev.map((item) => (item.id === id ? customer : item)).sort((a, b) => a.name.localeCompare(b.name))
      );
      return customer;
    }

    const batch = writeBatch(db);
    batch.set(
      doc(db, "customers", id),
      {
        ...customer,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    queueLocationWrite(batch, cleanInput.location);
    await batch.commit();
    notePendingWrite();
    return customer;
  };
  // Add more loan to an existing customer (e.g. they already owe 100, add 20 →
  // 120). Increments remainingLoan and records a "Loan Added" entry in bills[].
  const addLoanAmount = async (customerId, input) => {
    const current = customers.find((customer) => customer.id === customerId);
    if (!current) throw new Error("Customer record was not found.");
    const amount = nonNegativeNumber(input.amount);
    if (amount <= 0) throw new Error("Loan amount must be greater than zero.");

    const previousLoan = nonNegativeNumber(current.remainingLoan);
    const newRemaining = previousLoan + amount;
    const date = cleanText(input.date) || todayKey();
    const entry = {
      id: localId("loan"),
      date,
      type: "Loan Added",
      total: amount,
      paid: 0,
      remaining: 0,
      amountAdded: amount,
      notes: cleanText(input.notes),
      previousLoan,
      newLoan: newRemaining,
      items: []
    };
    const updated = {
      ...current,
      remainingLoan: newRemaining,
      loanDueDate: resolveLoanDueDate(carriedDueDate(current.loanDueDate, previousLoan), newRemaining, date),
      bills: [entry, ...(current.bills || [])]
    };

    if (!db) {
      setCustomers((prev) =>
        prev.map((item) => (item.id === customerId ? updated : item)).sort((a, b) => a.name.localeCompare(b.name))
      );
      return updated;
    }
    await setDoc(
      doc(db, "customers", customerId),
      {
        remainingLoan: updated.remainingLoan,
        loanDueDate: updated.loanDueDate,
        bills: updated.bills,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    notePendingWrite();
    return updated;
  };
  // ── Store cash book ───────────────────────────────────────────────────────
  // Money the shop spends (rent, salaries, fuel) or the owner puts in. Every
  // entry moves the till or the bank in the same batch that records it, so the
  // balance and its explanation can never disagree.
  const addStoreExpenses = async (inputs) => {
    // Validate every row before making any changes; retries cannot duplicate a
    // partially saved form because all entries share one atomic write batch.
    const entries = normalizeStoreExpenses(inputs, todayKey()).map((entry) => ({
      ...entry,
      createdBy: currentActor(),
      deletedAt: null
    }));
    const signedTotal = (account) => storeExpenseTotal(entries
      .filter((entry) => entry.account === account)
      .map((entry) => ({ amount: entry.type === "capital" ? entry.amount : -entry.amount })));
    const cash = signedTotal("cash");
    const bank = signedTotal("online");

    if (!db) {
      const local = entries.map((entry) => ({ ...entry, id: localId("expense"), createdAt: new Date().toISOString() }));
      setStoreExpenses((prev) => [...local, ...prev]);
      setLedger((prev) => ({
        cashBalance: prev.cashBalance + cash,
        bankBalance: prev.bankBalance + bank
      }));
      return local;
    }

    const batch = writeBatch(db);
    const summaries = new Map();
    const saved = entries.map((entry) => {
      const ref = doc(collection(db, "storeExpenses"));
      batch.set(ref, { id: ref.id, ...entry, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      const { date, type, account, amount } = entry;
      const field = type === "capital" ? "capitalIn" : account === "cash" ? "cashOut" : "onlineOut";
      [["salesDaily", date], ["salesMonthly", date.slice(0, 7)], ["salesYearly", date.slice(0, 4)]]
        .forEach(([name, period]) => {
          const key = `${name}/${period}`;
          const summary = summaries.get(key) || { name, period, amounts: {} };
          summary.amounts[field] = (summary.amounts[field] || 0) + Math.round(amount * 100);
          summaries.set(key, summary);
        });
      return { ...entry, id: ref.id };
    });
    applyLedgerDelta(batch, { cash, bank });
    summaries.forEach(({ name, period, amounts }) => {
      batch.set(doc(db, name, period), {
        period,
        ...Object.fromEntries(Object.entries(amounts).map(([field, paisa]) => [field, increment(paisa / 100)])),
        updatedAt: serverTimestamp()
      }, { merge: true });
    });
    await batch.commit();
    notePendingWrite();
    return saved;
  };

  const addStoreExpense = async (input) => (await addStoreExpenses([input]))[0];

  // Soft delete, and reverse the exact ledger movement the entry caused —
  // otherwise removing a mistaken expense would leave the till permanently short.
  const deleteStoreExpense = async (id) => {
    const entry = storeExpenses.find((row) => row.id === id);
    if (!entry) throw new Error("Expense was not found.");
    const reversal = entry.type === "capital" ? -entry.amount : entry.amount;

    if (!db) {
      setStoreExpenses((prev) => prev.filter((row) => row.id !== id));
      setLedger((prev) => ({
        cashBalance: prev.cashBalance + (entry.account === "cash" ? reversal : 0),
        bankBalance: prev.bankBalance + (entry.account === "online" ? reversal : 0)
      }));
      return;
    }

    const batch = writeBatch(db);
    batch.set(doc(db, "storeExpenses", id), {
      deletedAt: serverTimestamp(),
      deletedBy: currentActor(),
      updatedAt: serverTimestamp()
    }, { merge: true });
    applyLedgerDelta(batch, entry.account === "cash" ? { cash: reversal } : { bank: reversal });
    const period = entry.date;
    [["salesDaily", period], ["salesMonthly", period.slice(0, 7)], ["salesYearly", period.slice(0, 4)]]
      .forEach(([name, key]) => {
        batch.set(doc(db, name, key), {
          period: key,
          ...(entry.type === "capital"
            ? { capitalIn: increment(-entry.amount) }
            : entry.account === "cash"
              ? { cashOut: increment(-entry.amount) }
              : { onlineOut: increment(-entry.amount) }),
          updatedAt: serverTimestamp()
        }, { merge: true });
      });
    await batch.commit();
    notePendingWrite();
  };

  // F4 — record a direct loan payment against a customer (no billing). Reduces
  // remainingLoan, bumps totalPaid, and pushes a "Payment" entry into bills[]
  // so it shows in loan history alongside bill-loans and return adjustments.
  const recordLoanPayment = async (customerId, input) => {
    const current = customers.find((customer) => customer.id === customerId);
    if (!current) throw new Error("Customer record was not found.");
    const amount = nonNegativeNumber(input.amount);
    if (amount <= 0) throw new Error("Payment amount must be greater than zero.");

    const previousLoan = nonNegativeNumber(current.remainingLoan);
    const newRemaining = Math.max(0, previousLoan - amount);
    const date = cleanText(input.date) || todayKey();
    const paymentEntry = {
      id: localId("payment"),
      date,
      type: "Payment",
      total: 0,
      paid: amount,
      remaining: 0,
      paymentMethod: cleanText(input.method) || "cash",
      notes: cleanText(input.notes),
      previousLoan,
      newLoan: newRemaining
    };
    const updated = {
      ...current,
      remainingLoan: newRemaining,
      totalPaid: nonNegativeNumber(current.totalPaid) + amount,
      loanDueDate: resolveLoanDueDate(current.loanDueDate, newRemaining),
      bills: [paymentEntry, ...(current.bills || [])]
    };

    if (!db) {
      setCustomers((prev) =>
        prev.map((item) => (item.id === customerId ? updated : item)).sort((a, b) => a.name.localeCompare(b.name))
      );
      return updated;
    }

    // A repayment is real money arriving, so it moves the till/bank the same
    // way a sale does — batched with the customer write so the balance can't
    // record without the payment that caused it.
    const repayBatch = writeBatch(db);
    repayBatch.set(
      doc(db, "customers", customerId),
      {
        remainingLoan: updated.remainingLoan,
        totalPaid: updated.totalPaid,
        loanDueDate: updated.loanDueDate,
        bills: updated.bills,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    queueRepaymentMoney(
      repayBatch,
      date,
      isOnlineTender(paymentEntry.paymentMethod) ? { bank: amount } : { cash: amount }
    );
    await repayBatch.commit();
    notePendingWrite();
    return updated;
  };
  // The till/bank and period-total side of a loan repayment. One helper for
  // recording, correcting and deleting a payment, so a reversal touches exactly
  // the fields the original payment did. Deltas are signed: a correction passes
  // the net change per account, so each document gets a single write.
  // `writer` is a WriteBatch or a Transaction — both take set(ref, data, opts).
  const queueRepaymentMoney = (writer, date, { cash = 0, bank = 0 }) => {
    applyLedgerDelta(writer, { cash, bank });
    [["salesDaily", date], ["salesMonthly", date.slice(0, 7)], ["salesYearly", date.slice(0, 4)]]
      .forEach(([name, period]) => {
        writer.set(doc(db, name, period), {
          period,
          ...(cash ? { cashIn: increment(cash) } : {}),
          ...(bank ? { onlineIn: increment(bank) } : {}),
          loanRecovered: increment(cash + bank),
          updatedAt: serverTimestamp()
        }, { merge: true });
      });
  };
  // Correcting or deleting a recorded payment or loan rewrites one entry inside
  // the embedded bills[] array, so — like editProductPurchase — it runs in a
  // transaction against the server's copy of the customer. Writing back this
  // device's cached bills[] would silently drop a bill another till added in
  // the meantime, and reset the balance with it. Unlike checkout these are rare
  // admin corrections, so needing a connection is an acceptable price.
  // `plan` is one of the plan* functions in utils/loanCorrections.js: it
  // computes the new customer state and any till/bank movement (null when the
  // entry never moved money), and throws if the change isn't allowed.
  const commitLoanCorrection = async (customerId, plan) => {
    const withDueDate = (customer) => ({
      ...customer,
      loanDueDate: resolveLoanDueDate(customer.loanDueDate, customer.remainingLoan)
    });

    if (!db) {
      const current = customers.find((customer) => customer.id === customerId);
      if (!current) throw new Error("Customer record was not found.");
      const updated = withDueDate(plan(current).updated);
      setCustomers((prev) =>
        prev.map((item) => (item.id === customerId ? updated : item)).sort((a, b) => a.name.localeCompare(b.name))
      );
      return updated;
    }
    if (!navigator.onLine) {
      throw new Error("Changing a recorded payment or loan needs an internet connection. Connect and try again.");
    }

    const ref = doc(db, "customers", customerId);
    const updated = await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists()) throw new Error("Customer record was not found.");
      const planned = plan(customerFromDoc(snapshot.id, snapshot.data()));
      const next = withDueDate(planned.updated);
      tx.set(
        ref,
        {
          remainingLoan: next.remainingLoan,
          totalPaid: next.totalPaid,
          loanDueDate: next.loanDueDate,
          bills: next.bills,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
      if (planned.money) queueRepaymentMoney(tx, planned.money.date, planned.money);
      return next;
    });
    notePendingWrite();
    return updated;
  };
  const editLoanPayment = (customerId, entryId, input) =>
    commitLoanCorrection(customerId, (customer) => planPaymentEdit(customer, entryId, input, currentActor()));
  const deleteLoanPayment = (customerId, entryId, input) =>
    commitLoanCorrection(customerId, (customer) => planPaymentDelete(customer, entryId, input, currentActor()));
  const deleteLoanEntry = (customerId, entryId, input) =>
    commitLoanCorrection(customerId, (customer) => planLoanEntryDelete(customer, entryId, input, currentActor()));
  // F5 — record money the store borrows FROM a customer. Increases the
  // customer's borrowedBalance and logs a borrowHistory entry. The customer
  // must already exist (so they appear in customer/billing/loan search).
  const recordCustomerBorrow = async (customerId, input) => {
    const current = customers.find((customer) => customer.id === customerId);
    if (!current) throw new Error("Customer record was not found.");
    const amount = nonNegativeNumber(input.amount);
    if (amount <= 0) throw new Error("Borrowed amount must be greater than zero.");

    const before = nonNegativeNumber(current.borrowedBalance);
    const after = before + amount;
    const date = cleanText(input.date) || todayKey();
    const entry = {
      id: localId("borrow"),
      date,
      type: "Borrow",
      amount,
      notes: cleanText(input.notes),
      balanceAfter: after,
      by: currentActor()
    };
    const updated = {
      ...current,
      borrowedBalance: after,
      borrowHistory: [entry, ...(current.borrowHistory || [])]
    };

    if (!db) {
      setCustomers((prev) =>
        prev.map((item) => (item.id === customerId ? updated : item)).sort((a, b) => a.name.localeCompare(b.name))
      );
      return updated;
    }

    await setDoc(
      doc(db, "customers", customerId),
      {
        borrowedBalance: after,
        borrowHistory: updated.borrowHistory,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    notePendingWrite();
    return updated;
  };
  // Correct a previously recorded loan amount (e.g. a "Manual Loan" or
  // "Loan Added" entry was keyed wrong). Adjusts the customer's remainingLoan by
  // the difference and stamps a tamper-evident audit trail onto the entry so the
  // original value, who changed it and when are never lost (anti-fraud). The
  // audit trail is intentionally NOT included on the printed loan statement.
  const editLoanEntry = async (customerId, entryId, input) => {
    const current = customers.find((customer) => customer.id === customerId);
    if (!current) throw new Error("Customer record was not found.");
    const bills = Array.isArray(current.bills) ? current.bills : [];
    const entry = bills.find((b) => b.id === entryId);
    if (!entry) throw new Error("Loan entry was not found.");
    if (entry.deletedAt) throw new Error("This loan has been deleted and can't be edited.");
    const type = entry.type || "Bill";
    if (type !== "Manual Loan" && type !== "Loan Added") {
      throw new Error("Only loan amounts can be edited here.");
    }
    const newAmount = nonNegativeNumber(input.amount);
    if (newAmount <= 0) throw new Error("Loan amount must be greater than zero.");

    // The amount this entry contributed to the running balance.
    const oldAmount = nonNegativeNumber(entry.amountAdded ?? entry.total);
    const delta = newAmount - oldAmount;
    if (delta === 0) return current;

    const auditEntry = {
      at: new Date().toISOString(),
      by: currentActor(),
      from: oldAmount,
      to: newAmount,
      reason: cleanText(input.reason)
    };
    const updatedEntry = {
      ...entry,
      total: newAmount,
      ...(entry.amountAdded != null ? { amountAdded: newAmount } : {}),
      // A fully-unpaid manual loan tracks its amount in `remaining` too.
      ...(type === "Manual Loan" && nonNegativeNumber(entry.remaining) === oldAmount
        ? { remaining: newAmount }
        : {}),
      editedAt: auditEntry.at,
      editedBy: auditEntry.by,
      edits: [...(Array.isArray(entry.edits) ? entry.edits : []), auditEntry]
    };
    const newRemaining = Math.max(0, nonNegativeNumber(current.remainingLoan) + delta);
    const updated = {
      ...current,
      remainingLoan: newRemaining,
      loanDueDate: resolveLoanDueDate(current.loanDueDate, newRemaining),
      bills: bills.map((b) => (b.id === entryId ? updatedEntry : b))
    };

    if (!db) {
      setCustomers((prev) =>
        prev.map((item) => (item.id === customerId ? updated : item)).sort((a, b) => a.name.localeCompare(b.name))
      );
      return updated;
    }
    await setDoc(
      doc(db, "customers", customerId),
      {
        remainingLoan: updated.remainingLoan,
        loanDueDate: updated.loanDueDate,
        bills: updated.bills,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    notePendingWrite();
    return updated;
  };
  const deleteCustomer = (id) => softDelete("customers", id);
  const restoreCustomer = (id) => restoreRecord("customers", id);
  const deleteReceipt = async (id) => {
    if (!db) {
      setReceipts((prev) => prev.filter((receipt) => receipt.id !== id));
      return;
    }
    await softDelete("receipts", id);
  };
  const clearReceipts = async () => {
    if (!db) {
      setReceipts([]);
      return;
    }
    const batch = writeBatch(db);
    const stamp = { deletedAt: serverTimestamp(), deletedBy: currentActor(), updatedAt: serverTimestamp() };
    receipts.forEach((receipt) => batch.update(doc(db, "receipts", receipt.id), stamp));
    await batch.commit();
    notePendingWrite();
  };
  const saveSettings = async (nextStoreInfo, nextPrinterSettings) => {
    const cleanStore = {
      name: cleanText(nextStoreInfo.name),
      themeColor: shopTheme(nextStoreInfo.themeColor),
      address: nextStoreInfo.address.trim(),
      phone: nextStoreInfo.phone.trim()
    };
    if (!cleanStore.name) throw new Error("Store name is required.");
    if (cleanStore.name.length > 100) throw new Error("Store name must be 100 characters or fewer.");
    const cleanPrinter = {
      paperSize: nextPrinterSettings.paperSize,
      header: nextPrinterSettings.header.trim(),
      footer: nextPrinterSettings.footer.trim()
    };
    setStoreInfo(cleanStore);
    setPrinterSettings(cleanPrinter);
    if (!db) return;
    await setDoc(
      doc(db, "settings", "store"),
      {
        storeInfo: cleanStore,
        printerSettings: cleanPrinter,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    notePendingWrite();
  };
  const applyFinanceDelta = (batch, date, delta) => {
    const periods = [["salesDaily", date, setSalesDaily], ["salesMonthly", date.slice(0, 7), setSalesMonthly], ["salesYearly", date.slice(0, 4), setSalesYearly]];
    periods.forEach(([name, period, setter]) => {
      if (batch) {
        const fields = Object.fromEntries(FINANCE_FIELDS.map((key) => [key, increment(delta[key] || 0)]));
        batch.set(doc(db, name, period), { period, ...fields, updatedAt: serverTimestamp() }, { merge: true });
      } else {
        setter((previous) => {
          const old = previous.find((row) => row.period === period) || { period };
          const row = { ...old, ...Object.fromEntries(FINANCE_FIELDS.map((key) => [key, cleanNumber(old[key]) + (delta[key] || 0)])) };
          return [...previous.filter((entry) => entry.period !== period), row];
        });
      }
    });
  };

  const processSale = async (input) => {
    const remainingItems = normalizeRemainingItems(input.remainingItems || []);
    if (input.items.length === 0) throw new Error("Add at least one product to the cart.");
    // Aggregate by product + kind (piece | cotton) so each sub-inventory is
    // checked and decremented independently.
    const productTotals = /* @__PURE__ */ new Map();
    input.items.forEach((item) => {
      const quantity = nonNegativeNumber(item.quantity);
      if (quantity <= 0) return;
      const kind = item.kind === "cotton" ? "cotton" : "piece";
      const key = `${item.product.id}|${kind}`;
      const existing = productTotals.get(key);
      productTotals.set(key, {
        product: item.product,
        kind,
        quantity: (existing?.quantity || 0) + quantity
      });
    });
    if (productTotals.size === 0) throw new Error("Add at least one valid product quantity to the cart.");
    productTotals.forEach(({ product, kind, quantity }) => {
      const stock = stockValueFor(product, kind);
      if (quantity > stock) {
        const label = kind === "cotton" ? "cottons" : "pieces";
        throw new Error(`${product.name} has only ${stock} ${label} in stock.`);
      }
    });
    const normalizedCustomerId = sanitizeCustomerId(input.customerId);
    const existingCustomer = normalizedCustomerId ? customers.find((customer) => customer.id.toUpperCase() === normalizedCustomerId) : null;
    const requestedCustomerName = cleanText(input.customerName);
    const receiptId = db ? doc(collection(db, "receipts")).id : localId("receipt");
    const billNumber = await allocateBillNumber();
    const customerId = existingCustomer?.id || normalizedCustomerId || `CUST-${receiptId.slice(0, 8).toUpperCase()}`;
    const customerName = cleanText(existingCustomer?.name) || requestedCustomerName;
    if (!customerName) throw new Error("Customer name is required before billing.");
    const customerPhone = cleanText(input.customerPhone ?? existingCustomer?.phone);
    const customerPhone2 = cleanText(input.customerPhone2 ?? existingCustomer?.phone2);
    const customerLocation = cleanText(input.customerLocation) || existingCustomer?.location || "";
    const previousBalance = nonNegativeNumber(existingCustomer?.remainingLoan);
    const linePrice = (item) => item.manualUnitPrice != null ? nonNegativeNumber(item.manualUnitPrice) : priceFor(item.product, item.category, item.kind);
    const subtotal = input.items.reduce((sum, item) => sum + linePrice(item) * nonNegativeNumber(item.quantity), 0);
    const discount = nonNegativeNumber(input.discount);
    const tax = nonNegativeNumber(input.tax);
    // Extra charges added to the bill (e.g. "Fuel charges 200"); print on the
    // receipt. Up to 20 itemized expenses are supported; older callers may still
    // pass a single `expense`/`expenseLabel`, which we treat as one row.
    const expenses = (Array.isArray(input.expenses) ? input.expenses : [])
      .map((e) => ({ label: cleanText(e.label) || "Expenses", amount: nonNegativeNumber(e.amount) }))
      .filter((e) => e.amount > 0)
      .slice(0, 20);
    if (!expenses.length && nonNegativeNumber(input.expense) > 0) {
      expenses.push({ label: cleanText(input.expenseLabel) || "Expenses", amount: nonNegativeNumber(input.expense) });
    }
    const expense = expenses.reduce((sum, e) => sum + e.amount, 0);
    const expenseLabel = expenses.length === 1 ? expenses[0].label : "Expenses";
    const netSubtotal = Math.max(0, subtotal - discount + tax) + expense;
    const total = netSubtotal + previousBalance;
    // A bill is settled from up to three tenders. Storing AMOUNTS rather than a
    // "payment method" enum is what lets any split work — half cash half online,
    // 700/300, or three ways — without enumerating combinations. Whatever isn't
    // covered by cash + online + borrow becomes `remaining`, i.e. loan.
    // Older callers pass a single `paid`; treat that as cash so historical
    // behaviour and any un-migrated screen still works.
    const hasSplit = input.cashPaid != null || input.onlinePaid != null;
    const cashPaid = hasSplit ? nonNegativeNumber(input.cashPaid) : nonNegativeNumber(input.paid);
    const onlinePaid = hasSplit ? nonNegativeNumber(input.onlinePaid) : 0;
    const paid = cashPaid + onlinePaid;
    // F5 — optionally settle part/all of the bill from money the store owes.
    // Source is either the customer's borrowedBalance, or (borrowSource "lender")
    // a Borrowed-Loans lender's remaining amount passed in as borrowAvailable.
    const borrowedBalanceBefore = input.borrowSource === "lender"
      ? nonNegativeNumber(input.borrowAvailable)
      : nonNegativeNumber(existingCustomer?.borrowedBalance);
    const borrowDeduction = Math.min(nonNegativeNumber(input.borrowDeduction), borrowedBalanceBefore, total);
    const borrowedBalanceAfter = borrowedBalanceBefore - borrowDeduction;
    const effectivePaid = paid + borrowDeduction;
    const remaining = Math.max(0, total - effectivePaid);
    const change = Math.max(0, effectivePaid - total);
    const loanDueDate = resolveLoanDueDate(
      input.loanDueDate ?? carriedDueDate(existingCustomer?.loanDueDate, previousBalance),
      remaining
    );
    const date = todayKey();
    const createdAt = new Date().toISOString();
    const items = input.items.map((item) => {
      const isCotton = item.kind === "cotton";
      const p = products.find((product) => product.id === item.product.id) || item.product;
      const label = cleanText(isCotton ? (p.subUnit || "Cotton") : p.unit);
      return {
        productId: p.id,
        name: p.name,
        qty: nonNegativeNumber(item.quantity),
        price: linePrice(item),
        unitCost: productCost(p, isCotton ? "cotton" : "piece"),
        category: item.category || "standard",
        kind: isCotton ? "cotton" : "piece",
        // Packaging descriptor resolved for the form actually sold, so the
        // receipt can print e.g. "2 bags of 25kg" / "1 piece of 2kg".
        unitLabel: label,
        unitValue: nonNegativeNumber(isCotton ? p.cottonUnitValue : p.unitValue),
        baseUnit: cleanText(isCotton ? p.cottonBaseUnit : p.baseUnit),
        unit: label, // legacy field kept for older readers
        ...(item.measureLabel ? { measureLabel: item.measureLabel } : {})
      };
    });
    // F6 — most recent prior sale bill (entries without a `type` are sales),
    // used for the "previous bill" section on the printed receipt.
    const prevSale = (existingCustomer?.bills || []).find((entry) => !entry.type);
    const previousBill = prevSale
      ? { billNumber: prevSale.billNumber ?? null, id: prevSale.id, total: nonNegativeNumber(prevSale.total), date: prevSale.date || "" }
      : null;
    const receipt = {
      id: receiptId,
      finance: saleFinance(items, discount),
      remainingItems,
      billNumber,
      date,
      customerName,
      customerId,
      customerPhone,
      customerPhone2,
      customerLocation,
      subtotal,
      discount,
      tax,
      expense,
      expenseLabel,
      expenses,
      previousBalance,
      // What this bill actually charged for today's goods and services.
      // `total` adds the customer's previous outstanding balance on top,
      // so it must never be summed as a sales figure — doing that counts
      // old debt again on every subsequent bill.
      netSubtotal,
      total,
      paid,
      cashPaid,
      onlinePaid,
      remaining,
      change,
      // Derived label, kept so the receipt and older readers have something to
      // print. The amounts above are the source of truth.
      paymentMethod: describeTenders(cashPaid, onlinePaid, remaining),
      items,
      returnedItems: {},
      returnTotal: 0,
      status: "active",
      borrowDeduction,
      borrowedBalanceBefore,
      borrowedBalanceAfter,
      previousBill,
      createdAt,
      createdBy: currentActor()
    };
    receipt.whatsappConsentPhone = input.whatsappConsentPhone === receiptRecipient(receipt) ? input.whatsappConsentPhone : "";
    receipt.whatsappRequest = makeWhatsAppRequest(receipt, receipt.whatsappConsentPhone, "created", localId("wa"));
    // Full breakdown stored on the customer's loan history so a sale that mixes
    // an old balance with a new bill reads like a receipt (previous loan + this
    // bill + total payable + paid + remaining).
    const bill = {
      id: receipt.id, billNumber, date, total, paid, remaining, change, loanDueDate, items,
      subtotal, discount, expense, expenseLabel, expenses, previousBalance, remainingItems
    };
    const borrowEntry = borrowDeduction > 0
      ? { id: localId("borrow"), date, type: "Bill Deduction", amount: -borrowDeduction, billNumber, balanceAfter: borrowedBalanceAfter, notes: "" }
      : null;
    const nextBorrowHistory = borrowEntry
      ? [borrowEntry, ...(existingCustomer?.borrowHistory || [])]
      : existingCustomer?.borrowHistory || [];
    // Lender sales (borrowSource "lender") don't create a customer record — the
    // lender lives in the borrowedLoans collection; the POS records the
    // deduction there as a repayment.
    const shouldSaveCustomer = !input.skipCustomerSave;
    if (!db) {
      applyFinanceDelta(null, date, receipt.finance);
      setReceipts((prev) => [receipt, ...prev]);
      setProducts(
        (prev) => prev.map((product) => {
          let next = product;
          productTotals.forEach(({ product: p, kind, quantity }) => {
            if (p.id !== product.id) return;
            if (kind === "cotton") next = { ...next, cottonStock: Math.max(0, nonNegativeNumber(next.cottonStock) - quantity) };
            else next = { ...next, stock: Math.max(0, nonNegativeNumber(next.stock) - quantity) };
          });
          return next;
        })
      );
      setStockHistory((prev) => [
        ...Array.from(productTotals.values()).map(({ product, kind, quantity }) => ({
          id: localId("stock"),
          productId: product.id,
          productName: kind === "cotton" ? `${product.name} (Cotton)` : product.name,
          type: "Sale",
          quantity: -quantity,
          kind,
          date,
          by: currentActor(),
          receiptId
        })),
        ...prev
      ]);
      if (shouldSaveCustomer) {
        setCustomers((prev) => {
          const found = prev.find((customer) => customer.id === customerId);
          if (found) {
            return prev.map(
              (customer) => customer.id === customerId ? {
                ...customer,
                name: customerName,
                phone: customerPhone,
                phone2: customerPhone2,
                whatsappReceiptPhone: receipt.whatsappConsentPhone,
                location: customerLocation,
                remainingLoan: remaining,
                loanDueDate,
                totalBills: customer.totalBills + 1,
                totalPaid: customer.totalPaid + paid,
                borrowedBalance: borrowedBalanceAfter,
                borrowHistory: nextBorrowHistory,
                bills: [bill, ...customer.bills]
              } : customer
            );
          }
          return [
            ...prev,
            {
              id: customerId,
              name: customerName,
              phone: customerPhone,
              phone2: customerPhone2,
              whatsappReceiptPhone: receipt.whatsappConsentPhone,
              location: customerLocation,
              totalBills: 1,
              totalPaid: paid,
              remainingLoan: remaining,
              loanDueDate,
              bills: [bill]
            }
          ].sort((a, b) => a.name.localeCompare(b.name));
        });
      }
      return receipt;
    }
    const batch = writeBatch(db);
    const receiptRef = doc(db, "receipts", receiptId);
    applyFinanceDelta(batch, date, receipt.finance);
    batch.set(receiptRef, {
      ...receipt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    const whatsappQueue = whatsappQueueEntry(receiptId, receipt.whatsappRequest, serverTimestamp());
    if (whatsappQueue) batch.set(doc(db, "whatsappQueue", whatsappQueue.id), whatsappQueue.data);
    // Rolling sales totals for Reports, one document per calendar period.
    //
    // Reports used to add up the `receipts` collection directly, but that
    // subscription is capped at limit(500) — past 500 receipts every report
    // silently dropped the oldest sales and undercounted. Pre-aggregating here
    // means a report over any range reads a handful of tiny documents instead,
    // never depends on receipts still existing (so the 60-day purge is safe),
    // and counts walk-in sales, which write no customer record.
    //
    // increment() is used rather than a read-then-write because it needs no
    // round-trip: it queues offline and merges correctly when several devices
    // or several queued sales sync at once.
    const summaryDelta = {
      revenue: increment(paid),
      billCount: increment(1),
      itemCount: increment(items.length),
      discountTotal: increment(discount),
      // Money split by where it actually landed, so "today's cash" is readable
      // without scanning receipts. `loanGiven` is credit extended, not money in.
      cashIn: increment(cashPaid),
      onlineIn: increment(onlinePaid),
      loanGiven: increment(remaining),
      updatedAt: serverTimestamp()
    };
    const summaryPeriods = [
      ["salesDaily", date],
      ["salesMonthly", date.slice(0, 7)],
      ["salesYearly", date.slice(0, 4)]
    ];
    summaryPeriods.forEach(([collectionName, period]) => {
      batch.set(doc(db, collectionName, period), { period, ...summaryDelta }, { merge: true });
    });
    // Running till/bank balance. A single document so "cash in hand" is one
    // O(1) read instead of replaying every sale and expense ever recorded.
    applyLedgerDelta(batch, { cash: cashPaid, bank: onlinePaid });
    // Merge per-kind decrements into one update object per product (two
    // batch.update calls on the same doc would otherwise overwrite each other).
    const productUpdates = /* @__PURE__ */ new Map();
    productTotals.forEach(({ product, kind, quantity }) => {
      const fields = productUpdates.get(product.id) || {};
      fields[stockFieldFor(kind)] = increment(-quantity);
      productUpdates.set(product.id, fields);
      const historyRef = doc(collection(db, "stockHistory"));
      batch.set(historyRef, {
        id: historyRef.id,
        productId: product.id,
        productName: kind === "cotton" ? `${product.name} (Cotton)` : product.name,
        type: "Sale",
        quantity: -quantity,
        kind,
        date,
        by: currentActor(),
        receiptId,
        createdAt: serverTimestamp()
      });
    });
    productUpdates.forEach((fields, productId) => {
      batch.update(doc(db, "products", productId), { ...fields, updatedAt: serverTimestamp() });
    });
    if (shouldSaveCustomer) {
      const customerPayload = existingCustomer ? {
        id: existingCustomer.id,
        name: customerName,
        phone: customerPhone,
        phone2: customerPhone2,
        whatsappReceiptPhone: receipt.whatsappConsentPhone,
        location: customerLocation,
        totalBills: existingCustomer.totalBills + 1,
        totalPaid: existingCustomer.totalPaid + paid,
        remainingLoan: remaining,
        loanDueDate,
        borrowedBalance: borrowedBalanceAfter,
        borrowHistory: nextBorrowHistory,
        bills: [bill, ...existingCustomer.bills],
        updatedAt: serverTimestamp()
      } : {
        id: customerId,
        name: customerName,
        phone: customerPhone,
        phone2: customerPhone2,
        whatsappReceiptPhone: receipt.whatsappConsentPhone,
        location: customerLocation,
        totalBills: 1,
        totalPaid: paid,
        remainingLoan: remaining,
        loanDueDate,
        bills: [bill],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      batch.set(doc(db, "customers", customerId), customerPayload, { merge: true });
      queueLocationWrite(batch, customerLocation);
    }
    await batch.commit();
    notePendingWrite();
    return receipt;
  };
  // Process a return against an existing receipt. `returnLines` is an array of
  // { productId, category, qty }. `options.applyToLoan` (no default — the UI
  // forces an explicit choice) decides whether the refund reduces the
  // customer's remainingLoan or is paid back as cash. Mirrors processSale,
  // inverted: restocks inventory, logs a Return in stockHistory, updates the
  // receipt's returned-quantity ledger, optionally reduces the loan, and writes
  // an audit doc to the `returns` collection.
  // ── Correcting an already-issued bill ────────────────────────────────────
  //
  // Distinct from processReturn(): a return means goods physically came back
  // and produces a refund plus a Return record. This is for a bill that was
  // keyed wrong — nothing came back, so recording it as a return would inflate
  // the returns report and misstate refunds. Here the bill is amended in place,
  // keeping its bill number, and every change is stamped into an `edits[]`
  // audit trail (same anti-fraud pattern as editLoanEntry).
  //
  // Everything the original sale touched has to move with it, in ONE batch:
  // stock, the customer's loan and bill history, and the sales aggregates.
  // A partial apply here would silently desync the ledger from the shelf.
  const editReceipt = async (receiptId, input) => {
    let receipt = receipts.find((item) => item.id === receiptId);
    // The POS deliberately never subscribes to the receipts collection, so a
    // bill corrected straight after checkout isn't in local state. One targeted
    // document read is far cheaper than opening that 500-doc listener, and it
    // also guarantees we reconcile against the stored bill rather than a stale
    // in-memory copy.
    if (!receipt && db) {
      const snapshot = await getDoc(doc(db, "receipts", receiptId));
      if (snapshot.exists()) receipt = receiptFromDoc(snapshot.id, snapshot.data());
    }
    if (!receipt) throw new Error("Receipt was not found.");
    // A returned bill has stock and refunds already reconciled against it;
    // re-deriving both at once is ambiguous, so refuse rather than guess.
    if (nonNegativeNumber(receipt.returnTotal) > 0) {
      throw new Error("This bill has returns against it and can no longer be edited. Process another return instead.");
    }

    const reason = cleanText(input.reason);
    if (!reason) throw new Error("A reason is required when editing a bill.");
    const remainingItems = normalizeRemainingItems(input.remainingItems ?? receipt.remainingItems ?? []);

    const nextItems = (input.items || [])
      .map((item) => ({
        unitCost: editedItemCost(item, receipt.items || [], products),
        productId: String(item.productId || ""),
        name: cleanText(item.name),
        qty: nonNegativeNumber(item.qty),
        price: nonNegativeNumber(item.price),
        category: item.category || "standard",
        kind: item.kind === "cotton" ? "cotton" : "piece",
        unitLabel: cleanText(item.unitLabel),
        unitValue: nonNegativeNumber(item.unitValue),
        baseUnit: cleanText(item.baseUnit),
        unit: cleanText(item.unit || item.unitLabel),
        ...(item.measureLabel ? { measureLabel: item.measureLabel } : {})
      }))
      .filter((item) => item.productId && item.qty > 0);
    if (nextItems.length === 0) {
      throw new Error("A bill must keep at least one item. Delete the bill instead of emptying it.");
    }

    // Net stock movement per product+kind. Only the difference is applied —
    // an unchanged line must not churn stock at all.
    const qtyByKey = (items) => {
      const map = new Map();
      items.forEach((item) => {
        const kind = item.kind === "cotton" ? "cotton" : "piece";
        const key = `${item.productId}|${kind}`;
        const prev = map.get(key);
        map.set(key, {
          productId: item.productId,
          name: item.name,
          kind,
          qty: (prev?.qty || 0) + nonNegativeNumber(item.qty)
        });
      });
      return map;
    };
    const before = qtyByKey(receipt.items || []);
    const after = qtyByKey(nextItems);

    const deltas = [];
    new Set([...before.keys(), ...after.keys()]).forEach((key) => {
      const oldQty = before.get(key)?.qty || 0;
      const newQty = after.get(key)?.qty || 0;
      const delta = newQty - oldQty;
      if (Math.abs(delta) < 1e-9) return;
      const info = after.get(key) || before.get(key);
      deltas.push({ ...info, delta });
    });

    // Adding to a bill has to respect what's actually on the shelf.
    deltas.forEach(({ productId, name, kind, delta }) => {
      if (delta <= 0) return;
      const product = products.find((item) => item.id === productId);
      const available = product ? stockValueFor(product, kind) : 0;
      if (delta > available + 1e-9) {
        const label = kind === "cotton" ? "cotton" : "pieces";
        throw new Error(`${name} has only ${available} ${label} in stock — cannot add ${delta} more.`);
      }
    });

    // previousBalance and borrowDeduction are historical facts about the moment
    // the bill was issued; they are deliberately not recomputed here.
    const previousBalance = nonNegativeNumber(receipt.previousBalance);
    const borrowDeduction = nonNegativeNumber(receipt.borrowDeduction);
    const tax = nonNegativeNumber(receipt.tax);
    // Extra charges are a correctable part of the bill, same as the line items:
    // a wrongly-keyed "Fuel 2000" has to be fixable without voiding the sale.
    // Callers that don't send `expenses` leave the bill's own rows untouched.
    const expenses = (Array.isArray(input.expenses) ? input.expenses : (receipt.expenses || []))
      .map((entry) => ({ label: cleanText(entry.label) || "Expenses", amount: nonNegativeNumber(entry.amount) }))
      .filter((entry) => entry.amount > 0)
      .slice(0, 20);
    const expense = expenses.reduce((sum, entry) => sum + entry.amount, 0);
    const expenseLabel = expenses.length === 1 ? expenses[0].label : "Expenses";
    const discount = input.discount != null ? nonNegativeNumber(input.discount) : nonNegativeNumber(receipt.discount);
    const paid = input.paid != null ? nonNegativeNumber(input.paid) : nonNegativeNumber(receipt.paid);

    const subtotal = nextItems.reduce((sum, item) => sum + item.price * item.qty, 0);
    const netSubtotal = Math.max(0, subtotal - discount + tax) + expense;
    const total = netSubtotal + previousBalance;
    const effectivePaid = paid + borrowDeduction;
    const remaining = Math.max(0, total - effectivePaid);
    const change = Math.max(0, effectivePaid - total);

    const auditEntry = {
      at: new Date().toISOString(),
      by: currentActor(),
      reason,
      fromTotal: nonNegativeNumber(receipt.total),
      toTotal: total,
      fromPaid: nonNegativeNumber(receipt.paid),
      toPaid: paid,
      fromItemCount: (receipt.items || []).length,
      toItemCount: nextItems.length,
      fromRemainingItems: receipt.remainingItems || [],
      toRemainingItems: remainingItems,
      fromExpense: nonNegativeNumber(receipt.expense),
      toExpense: expense
    };

    const finance = saleFinance(nextItems, discount);
    const financeDelta = financeDifference(finance, receipt.finance);
    const whatsappConsentPhone = Object.hasOwn(input, "whatsappConsentPhone")
      ? (input.whatsappConsentPhone === receiptRecipient(receipt) ? input.whatsappConsentPhone : "")
      : (receipt.whatsappConsentPhone || "");
    const patch = {
      whatsappConsentPhone,
      whatsappRequest: makeWhatsAppRequest(receipt, whatsappConsentPhone, "updated", localId("wa")),
      finance,
      items: nextItems,
      remainingItems,
      subtotal,
      netSubtotal,
      discount,
      expense,
      expenseLabel,
      expenses,
      total,
      paid,
      remaining,
      change,
      editedAt: auditEntry.at,
      editedBy: auditEntry.by,
      edits: [...(Array.isArray(receipt.edits) ? receipt.edits : []), auditEntry]
    };

    const customer = receipt.customerId ? customers.find((item) => item.id === receipt.customerId) : null;
    const loanDelta = remaining - nonNegativeNumber(receipt.remaining);
    const paidDelta = paid - nonNegativeNumber(receipt.paid);

    if (!db) {
      applyFinanceDelta(null, String(receipt.date || todayKey()), financeDelta);
      setReceipts((prev) => prev.map((item) => (item.id === receiptId ? { ...item, ...patch } : item)));
      setProducts(previous => previous.map(product => {
        let next = product;
        for (const line of deltas.filter(entry => entry.productId === product.id)) {
          const field = stockFieldFor(line.kind);
          next = { ...next, [field]: Math.max(0, nonNegativeNumber(next[field]) - line.delta) };
        }
        return next;
      }));
      if (customer) setCustomers(previous => previous.map(row => row.id === customer.id ? {
        ...row,
        remainingLoan: Math.max(0, nonNegativeNumber(row.remainingLoan) + loanDelta),
        totalPaid: Math.max(0, nonNegativeNumber(row.totalPaid) + paidDelta),
        bills: row.bills.map(entry => entry.id === receiptId ? { ...entry, items: nextItems, remainingItems, subtotal, discount, expense, expenseLabel, expenses, total, paid, remaining, change } : entry)
      } : row));
      return { ...receipt, ...patch };
    }

    const batch = writeBatch(db);
    batch.update(doc(db, "receipts", receiptId), { ...patch, updatedAt: serverTimestamp() });
    const whatsappQueue = whatsappQueueEntry(receiptId, patch.whatsappRequest, serverTimestamp());
    if (whatsappQueue) batch.set(doc(db, "whatsappQueue", whatsappQueue.id), whatsappQueue.data);

    const date = todayKey();
    const by = currentActor();
    // Merge per-product updates so two kinds of the same product don't
    // overwrite each other with separate update() calls on one document.
    const productUpdates = new Map();
    deltas.forEach(({ productId, name, kind, delta }) => {
      const fields = productUpdates.get(productId) || {};
      fields[stockFieldFor(kind)] = increment(-delta);
      productUpdates.set(productId, fields);
      const historyRef = doc(collection(db, "stockHistory"));
      batch.set(historyRef, {
        id: historyRef.id,
        productId,
        productName: kind === "cotton" ? `${name} (Cotton)` : name,
        // Its own type, so a corrected bill is never mistaken for a sale or a
        // return when someone audits stock movement later.
        type: "Bill Edit",
        quantity: -delta,
        kind,
        date,
        by,
        receiptId,
        createdAt: serverTimestamp()
      });
    });
    productUpdates.forEach((fields, productId) => {
      batch.update(doc(db, "products", productId), { ...fields, updatedAt: serverTimestamp() });
    });

    if (customer) {
      const nextBills = (customer.bills || []).map((entry) =>
        entry.id === receiptId
          ? { ...entry, items: nextItems, remainingItems, subtotal, discount, expense, expenseLabel, expenses, total, paid, remaining, change }
          : entry
      );
      batch.set(
        doc(db, "customers", customer.id),
        {
          whatsappReceiptPhone: whatsappConsentPhone,
          remainingLoan: Math.max(0, nonNegativeNumber(customer.remainingLoan) + loanDelta),
          totalPaid: Math.max(0, nonNegativeNumber(customer.totalPaid) + paidDelta),
          bills: nextBills,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
    }

    // Keep Reports honest: apply only the difference, on the period the bill
    // was originally dated to — not today, or an edit would move revenue
    // between months.
    const billDate = String(receipt.date || date);
    applyFinanceDelta(batch, billDate, financeDelta);
    const summaryDelta = {
      revenue: increment(paidDelta),
      itemCount: increment(nextItems.length - (receipt.items || []).length),
      discountTotal: increment(discount - nonNegativeNumber(receipt.discount)),
      updatedAt: serverTimestamp()
    };
    [
      ["salesDaily", billDate],
      ["salesMonthly", billDate.slice(0, 7)],
      ["salesYearly", billDate.slice(0, 4)]
    ].forEach(([collectionName, period]) => {
      batch.set(doc(db, collectionName, period), { period, ...summaryDelta }, { merge: true });
    });

    await batch.commit();
    notePendingWrite();
    return { ...receipt, ...patch };
  };
  const transferReceipt = async (receiptId, targetCustomerId, input) => {
    const actor = currentActor();
    const at = new Date().toISOString();
    const plan = (receipt, source, target) => {
      const result = planReceiptTransfer(receipt, source, target, input, actor, at);
      for (const [patch, customer] of [[result.sourcePatch, source], [result.targetPatch, target]]) {
        if (patch) patch.loanDueDate = resolveLoanDueDate(carriedDueDate(customer?.loanDueDate, customer?.remainingLoan), patch.remainingLoan);
      }
      result.receiptPatch.paymentMethod = describeTenders(receipt.cashPaid, receipt.onlinePaid, result.receiptPatch.remaining);
      result.targetPatch.bills[0].loanDueDate = result.targetPatch.loanDueDate;
      return result;
    };
    if (!db) {
      const receipt = receipts.find(row => row.id === receiptId);
      if (!receipt) throw new Error("Receipt was not found.");
      const source = customers.find(row => row.id === receipt.customerId);
      const target = customers.find(row => row.id === targetCustomerId);
      const { receiptPatch, sourcePatch, targetPatch } = plan(receipt, source, target);
      setCustomers(previous => previous.map(row => row.id === targetCustomerId ? { ...row, ...targetPatch }
        : sourcePatch && row.id === source.id ? { ...row, ...sourcePatch } : row));
      setReceipts(previous => previous.map(row => row.id === receiptId ? { ...row, ...receiptPatch } : row));
      return { ...receipt, ...receiptPatch };
    }
    if (!navigator.onLine) throw new Error("Transferring a bill needs an internet connection. Connect and try again.");
    const receiptRef = doc(db, "receipts", receiptId);
    const result = await runTransaction(db, async tx => {
      const receiptSnapshot = await tx.get(receiptRef);
      if (!receiptSnapshot.exists()) throw new Error("Receipt was not found.");
      const receipt = receiptFromDoc(receiptSnapshot.id, receiptSnapshot.data());
      const targetRef = doc(db, "customers", targetCustomerId);
      const targetSnapshot = await tx.get(targetRef);
      const sourceRef = receipt.customerId ? doc(db, "customers", receipt.customerId) : null;
      const sourceSnapshot = sourceRef ? await tx.get(sourceRef) : null;
      const source = sourceSnapshot?.exists() ? customerFromDoc(sourceSnapshot.id, sourceSnapshot.data()) : null;
      const target = targetSnapshot.exists() ? customerFromDoc(targetSnapshot.id, targetSnapshot.data()) : null;
      const { receiptPatch, sourcePatch, targetPatch } = plan(receipt, source, target);
      tx.update(receiptRef, { ...receiptPatch, updatedAt: serverTimestamp() });
      if (sourcePatch) tx.update(sourceRef, { ...sourcePatch, updatedAt: serverTimestamp() });
      tx.update(targetRef, { ...targetPatch, updatedAt: serverTimestamp() });
      // No stock, cash, bank or sales aggregate changes: ownership only.
      return { ...receipt, ...receiptPatch };
    });
    notePendingWrite();
    return result;
  };
  const processReturn = async (receiptId, returnLines, options = {}) => {
    const receipt = receipts.find((item) => item.id === receiptId);
    if (!receipt) throw new Error("Receipt was not found.");

    // bought quantities + prices keyed per pricing-category line
    const lineInfo = new Map();
    receipt.items.forEach((item) => {
      const kind = item.kind === "cotton" ? "cotton" : "piece";
      const key = returnLineKey(item.productId, item.category, kind);
      const existing = lineInfo.get(key);
      lineInfo.set(key, {
        productId: item.productId,
        name: item.name,
        category: item.category || "standard",
        kind,
        price: nonNegativeNumber(item.price),
        unitCost: actualCost(item.unitCost) === null || (existing && existing.unitCost === null) ? null
          : ((existing?.unitCost || 0) * (existing?.bought || 0) + item.unitCost * nonNegativeNumber(item.qty)) / ((existing?.bought || 0) + nonNegativeNumber(item.qty) || 1),
        bought: (existing?.bought || 0) + nonNegativeNumber(item.qty)
      });
    });

    const alreadyReturned = { ...(receipt.returnedItems || {}) };
    const cleanLines = [];
    (returnLines || []).forEach((line) => {
      const key = returnLineKey(line.productId, line.category, line.kind);
      const info = lineInfo.get(key);
      const qty = nonNegativeNumber(line.qty);
      if (!info || qty <= 0) return;
      const prevReturned = nonNegativeNumber(alreadyReturned[key]);
      const returnable = info.bought - prevReturned;
      if (qty > returnable + 1e-9) {
        throw new Error(`Cannot return ${qty} of ${info.name}. Only ${returnable} left to return.`);
      }
      cleanLines.push({ key, ...info, qty, lineRefund: info.price * qty });
      alreadyReturned[key] = prevReturned + qty;
    });

    if (cleanLines.length === 0) throw new Error("Select at least one item and quantity to return.");

    const refundTotal = cleanLines.reduce((sum, line) => sum + line.lineRefund, 0);

    // determine cumulative receipt status
    let fullyReturned = true;
    lineInfo.forEach((info, key) => {
      if (nonNegativeNumber(alreadyReturned[key]) + 1e-9 < info.bought) fullyReturned = false;
    });
    const newReturnTotal = nonNegativeNumber(receipt.returnTotal) + refundTotal;
    const newStatus = fullyReturned ? "fully_returned" : "partially_returned";

    // loan adjustment
    const customer = receipt.customerId ? customers.find((c) => c.id === receipt.customerId) : null;
    const previousLoan = nonNegativeNumber(customer?.remainingLoan);
    const applyToLoan = Boolean(options.applyToLoan) && previousLoan > 0;
    const loanAdjustment = applyToLoan ? Math.min(refundTotal, previousLoan) : 0;
    const cashRefund = refundTotal - loanAdjustment;
    const newLoan = previousLoan - loanAdjustment;

    const date = todayKey();
    const returnId = db ? doc(collection(db, "returns")).id : localId("return");
    const by = currentActor();
    const returnDoc = {
      id: returnId,
      receiptId,
      billNumber: receipt.billNumber ?? null,
      customerId: receipt.customerId || "",
      customerName: receipt.customerName || "",
      items: cleanLines.map((line) => ({
        productId: line.productId,
        name: line.name,
        category: line.category,
        kind: line.kind,
        qty: line.qty,
        price: line.price,
        unitCost: line.unitCost,
        lineRefund: line.lineRefund
      })),
      refundTotal,
      loanAdjustment,
      cashRefund,
      previousLoan,
      newLoan,
      date,
      by
    };
    const returnBillEntry = {
      id: returnId,
      billNumber: receipt.billNumber ?? null,
      date,
      type: "Return",
      refundTotal,
      loanAdjustment,
      total: -loanAdjustment,
      paid: 0,
      remaining: 0,
      receiptId,
      items: returnDoc.items
    };

    if (!db) {
      applyFinanceDelta(null, date, receipt.finance ? returnFinance(cleanLines) : { untrackedReturns: 1 });
      setReturns((prev) => [{ ...returnDoc, createdAt: new Date().toISOString() }, ...prev]);
      setReceipts((prev) =>
        prev.map((item) =>
          item.id === receiptId
            ? { ...item, returnedItems: alreadyReturned, returnTotal: newReturnTotal, status: newStatus }
            : item
        )
      );
      setProducts((prev) =>
        prev.map((product) => {
          let next = product;
          cleanLines.forEach((line) => {
            if (line.productId !== product.id) return;
            if (line.kind === "cotton") next = { ...next, cottonStock: nonNegativeNumber(next.cottonStock) + line.qty };
            else next = { ...next, stock: nonNegativeNumber(next.stock) + line.qty };
          });
          return next;
        })
      );
      setStockHistory((prev) => [
        ...cleanLines.map((line) => ({
          id: localId("stock"),
          productId: line.productId,
          productName: line.kind === "cotton" ? `${line.name} (Cotton)` : line.name,
          type: "Return",
          quantity: line.qty,
          kind: line.kind,
          date,
          by,
          receiptId
        })),
        ...prev
      ]);
      if (loanAdjustment > 0 && customer) {
        setCustomers((prev) =>
          prev.map((item) =>
            item.id === customer.id
              ? {
                  ...item,
                  remainingLoan: newLoan,
                  loanDueDate: resolveLoanDueDate(item.loanDueDate, newLoan),
                  bills: [returnBillEntry, ...(item.bills || [])]
                }
              : item
          )
        );
      }
      notePendingWrite();
      return returnDoc;
    }

    const batch = writeBatch(db);
    applyFinanceDelta(batch, date, receipt.finance ? returnFinance(cleanLines) : { untrackedReturns: 1 });
    // restock + audit per line; aggregate per-product field increments (piece →
    // stock, cotton → cottonQuantity) into one update so they don't overwrite.
    const productUpdates = new Map();
    cleanLines.forEach((line) => {
      const fields = productUpdates.get(line.productId) || {};
      const field = stockFieldFor(line.kind);
      // increment() can't be read back here, so re-create per accumulation by
      // tracking raw totals and building increments after the loop.
      fields[field] = (fields[field] || 0) + line.qty;
      productUpdates.set(line.productId, fields);
      const historyRef = doc(collection(db, "stockHistory"));
      batch.set(historyRef, {
        id: historyRef.id,
        productId: line.productId,
        productName: line.kind === "cotton" ? `${line.name} (Cotton)` : line.name,
        type: "Return",
        quantity: line.qty,
        kind: line.kind,
        date,
        by,
        receiptId,
        createdAt: serverTimestamp()
      });
    });
    productUpdates.forEach((fields, productId) => {
      // only restock products that still exist
      if (!products.some((p) => p.id === productId)) return;
      const update = { updatedAt: serverTimestamp() };
      Object.entries(fields).forEach(([field, qty]) => { update[field] = increment(qty); });
      batch.update(doc(db, "products", productId), update);
    });
    batch.update(doc(db, "receipts", receiptId), {
      returnedItems: alreadyReturned,
      returnTotal: newReturnTotal,
      status: newStatus,
      updatedAt: serverTimestamp()
    });
    if (loanAdjustment > 0 && customer) {
      batch.set(
        doc(db, "customers", customer.id),
        {
          remainingLoan: newLoan,
          loanDueDate: resolveLoanDueDate(customer.loanDueDate, newLoan),
          bills: [returnBillEntry, ...(customer.bills || [])],
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
    }
    batch.set(doc(db, "returns", returnId), { ...returnDoc, createdAt: serverTimestamp() });
    await batch.commit();
    notePendingWrite();
    return returnDoc;
  };
  return <AppContext.Provider
    value={{
      language,
      setLanguage,
      t,
      isOnline,
      firebaseReady: Boolean(db),
      firebaseError,
      isLoading,
      products,
      addProduct,
      updateProduct,
      deleteProduct,
      setProductUnitPrice,
      updateProductPrices,
      addProductPurchase,
      editProductPurchase,
      deleteProductPurchase,
      restockProduct,
      customers,
      deletedCustomers,
      deletedProducts,
      deletedEmployees,
      deletedReceipts,
      restoreCustomer,
      restoreRecord,
      locations,
      addCustomer,
      updateCustomer,
      addLoan,
      updateLoan,
      addLoanAmount,
      recordLoanPayment,
      // Store cash book + running till/bank balance
      storeExpenses,
      addStoreExpense,
      addStoreExpenses,
      deleteStoreExpense,
      ledger,
      recordCustomerBorrow,
      editLoanEntry,
      editLoanPayment,
      deleteLoanPayment,
      deleteLoanEntry,
      employees,
      addEmployee,
      updateEmployee,
      updateEmployeePassword,
      deleteEmployee,
      deleteCustomer,
      deleteReceipt,
      clearReceipts,
      storeInfo,
      printerSettings,
      saveSettings,
      receipts,
      receiptsMonth,
      returns,
      stockHistory,
      salesDaily,
      salesMonthly,
      salesYearly,
      processSale,
      processReturn,
      editReceipt,
      transferReceipt,
      acquireCollection,
      pendingSync,
      showToast,
      showSuccess,
      showError
    }}
  >
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </AppContext.Provider>;
}
function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}

// Subscribe to a large, lazily-loaded collection (receipts | returns |
// stockHistory) only while the calling screen is mounted. The underlying
// Firestore listener is shared across consumers and closed when the last one
// unmounts, so off-screen data costs zero reads.
function useLiveCollection(name) {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useLiveCollection must be used within AppProvider");
  const { acquireCollection } = ctx;
  useEffect(() => acquireCollection(name), [acquireCollection, name]);
  return ctx[name];
}

export {
  AppProvider,
  useApp,
  useLiveCollection,
  productFromDoc
};
