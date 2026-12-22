import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router";
import { collection, addDoc, doc, updateDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../../firebase";
import { useApp, productFromDoc } from "../../context/AppContext.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { usePersistedCart } from "../../hooks/usePersistedCart.js";
import { buildReceiptRecord, saveReceipt } from "../../services/receiptService.js";
import { fetchBorrowedLoans, addRepayment } from "../../services/borrowedLoanService.js";
import { ReceiptModal } from "./ReceiptModal.jsx";
import { EditBillModal } from "./EditBillModal.jsx";
import { AddToCartPopup } from "./AddToCartPopup.jsx";
import { RemainingItemsEditor } from "./RemainingItemsEditor.jsx";
import { normalizeRemainingItems } from "../../utils/remainingItems.js";
import { ExpensesEditor, emptyExpense, normalizeExpenses } from "./ExpensesEditor.jsx";
import { PaymentTenders } from "./PaymentTenders.jsx";
import { ProductModal } from "../admin/ProductModal.jsx";
import { PurchaseCostSheet } from "../common/PurchaseHistory.jsx";
import { mergePurchases } from "../../utils/purchases.js";
import {
  getPrice, kindStock, CAT_CONFIG, KIND_LABEL, formatQty
} from "../../utils/saleHelpers.js";
import {
  Search, Plus, Minus, ShoppingCart, AlertTriangle, CheckCircle,
  X, User, CreditCard, Receipt, FileText, MapPin, Package,
  ChevronRight, ShoppingBag, Menu, PackagePlus,
  Undo2, Wallet, Percent, Clock, Pencil
} from "lucide-react";

// Effective per-stock-unit price for a cart line (manual weighed price overrides
// the product's tier price).
function lineUnitPrice(item) {
  return item.manualUnitPrice != null
    ? Number(item.manualUnitPrice)
    : getPrice(item.product, item.category, item.kind || "piece");
}

/* ── Product search ranking ───────────────────────────────────────── */
// How many matches to render at once. Ranking puts the intended item in the
// first rows, so this only ever truncates idle browsing of a big catalogue.
const PRODUCT_RESULT_LIMIT = 50;

// Score one product against the search tokens — lower is better, null means it
// doesn't match at all. Every token must match somewhere, so typing more words
// always narrows ("chi ric" finds "Chicken Rice", not everything with an "i").
// The tiers below are what put an exact prefix above an incidental substring.
function matchScore(product, tokens) {
  const name = (product.name || "").toLowerCase();
  const words = name.split(/\s+/).filter(Boolean);
  // Cashiers often know an item by brand or category rather than its full
  // name, so these match too — just ranked below any hit on the name itself.
  const secondary = [product.company, product.category, product.flavor]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  let score = 0;
  for (const token of tokens) {
    if (name.startsWith(token)) score += 0;
    else if (words.some((word) => word.startsWith(token))) score += 1;
    else if (name.includes(token)) score += 3;
    else if (secondary.includes(token)) score += 6;
    else return null;
  }
  return score;
}

/* ── Overpayment ("Change") Popup ─────────────────────────────────── */
// Shown right after checkout when the customer paid more than the bill.
// Asks the cashier what to do with the extra rather than assuming it's
// always handed back as cash — some regulars prefer to leave it on account.
function ChangeCreditPopup({ info, newCustomerName, setNewCustomerName, saving, error, onGiveCash, onSaveCredit }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative w-full sm:max-w-sm glass-card rounded-t-3xl sm:rounded-3xl p-6 sm:p-8 text-center animate-slide-up">
        <div className="w-16 h-16 bg-purple-100 rounded-3xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-purple-100">
          <Wallet size={30} className="text-purple-600" />
        </div>
        <h2 className="text-xl font-extrabold text-gray-900 mb-1">Extra Payment</h2>
        <p className="text-gray-500 text-sm mb-5">
          The customer paid <span className="font-bold text-purple-700">PKR {info.amount.toLocaleString()}</span> more than the bill.
          {!info.isWalkIn && <> Save it to <span className="font-semibold text-gray-700">{info.name}</span>'s account as credit?</>}
        </p>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-100 px-3.5 py-3 text-xs font-semibold text-red-600 flex items-start gap-2 mb-4 text-left">
            <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
            {error}
          </div>
        )}

        {info.isWalkIn && (
          <div className="mb-4 text-left">
            <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wide">Customer Name</label>
            <input
              type="text"
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
              placeholder="Name to save the credit against"
              className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-purple-500 focus:ring-2 focus:ring-purple-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all"
            />
            <p className="text-[11px] text-gray-400 mt-1.5">A customer record will be created to hold this credit.</p>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            onClick={onSaveCredit}
            disabled={saving}
            className="w-full py-3.5 bg-purple-600 hover:bg-purple-700 disabled:bg-purple-300 text-white rounded-2xl font-bold transition-colors flex items-center justify-center gap-2 shadow-sm shadow-purple-200"
          >
            <Wallet size={18} />
            {saving ? "Saving…" : `Save PKR ${info.amount.toLocaleString()} as Credit`}
          </button>
          <button
            onClick={onGiveCash}
            disabled={saving}
            className="w-full py-3.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-2xl font-bold transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
          >
            Give as Cash Change
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Mobile Cart Drawer ──────────────────────────────────────────── */
function MobileCartDrawer({
  cart, updateQty, removeItem, clearCart,
  subtotal, netSubtotal, totalPayable, previousBalance,
  cashAmount, setCashAmount, onlineAmount, setOnlineAmount, dueNow, paid, remaining, change,
  discountInput, setDiscountInput, discountVal,
  expenses, setExpenses, expenseItems, expenseVal,
  remainingItems, setRemainingItems,
  borrowedBalance, useBorrowed, setUseBorrowed, borrowDeduction,
  handleCheckout, saving, error, onClose
}) {
  const { t } = useApp();
  const itemCount = cart.length;

  return (
    <div className="fixed inset-0 z-50 flex flex-col">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative mt-auto w-full bg-white rounded-t-3xl shadow-2xl flex flex-col animate-slide-up" style={{ maxHeight: "92vh" }}>
        {/* Handle */}
        <div className="flex justify-center pt-3 pb-2 flex-shrink-0">
          <div className="w-10 h-1 bg-gray-200 rounded-full" />
        </div>

        {/* Header */}
        <div className="px-5 pb-3 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-emerald-50 rounded-xl flex items-center justify-center">
              <ShoppingCart size={15} className="text-emerald-600" />
            </div>
            <span className="font-bold text-gray-800 text-sm">Cart</span>
            {itemCount > 0 && (
              <span className="bg-emerald-600 text-white text-xs font-extrabold w-5 h-5 rounded-full flex items-center justify-center">
                {itemCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {cart.length > 0 && (
              <button onClick={() => { clearCart(); setRemainingItems([]); }} className="text-xs text-red-400 hover:text-red-500 font-bold transition-colors">
                Clear all
              </button>
            )}
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 transition-colors"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto scrollbar-thin">
          {/* Cart items */}
          <div className="p-4 space-y-2">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <ShoppingBag size={32} className="text-gray-200 mb-2" />
                <p className="text-sm font-semibold text-gray-400">{t("emptyCart")}</p>
                <p className="text-xs text-gray-300 mt-1">{t("addProductsToStart")}</p>
              </div>
            ) : (
              cart.map((item, idx) => (
                <div key={item.lineId || `${item.product.id}-${item.category}-${item.kind || "piece"}`} className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl">
                  <div className={`w-1 h-12 rounded-full flex-shrink-0 bg-gradient-to-b ${CAT_CONFIG[item.category].gradient}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-gray-800 truncate leading-tight">
                      {item.product.name}
                      <span className="ml-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1.5 py-0.5">{KIND_LABEL[item.kind || "piece"]}</span>
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      <span className={`font-semibold ${CAT_CONFIG[item.category].color}`}>{CAT_CONFIG[item.category].label}</span>
                      {" · "}{item.measureLabel ? `${item.measureLabel} · PKR ${(lineUnitPrice(item) * item.quantity).toLocaleString()}` : `PKR ${lineUnitPrice(item).toLocaleString()} × ${item.quantity}`}
                    </p>
                  </div>
                  <p className="text-sm font-extrabold text-gray-900 flex-shrink-0">
                    PKR {(lineUnitPrice(item) * item.quantity).toLocaleString()}
                  </p>
                  <div className="flex items-center gap-0.5 flex-shrink-0">
                    <button onClick={() => updateQty(idx, -1)} className="w-7 h-7 bg-white border border-gray-200 rounded-lg flex items-center justify-center text-gray-600 hover:bg-gray-100 transition-colors">
                      <Minus size={11} />
                    </button>
                    <span className="w-6 text-center text-xs font-bold text-gray-800">{formatQty(item.quantity)}</span>
                    <button onClick={() => updateQty(idx, 1)} className="w-7 h-7 bg-white border border-gray-200 rounded-lg flex items-center justify-center text-gray-600 hover:bg-gray-100 transition-colors">
                      <Plus size={11} />
                    </button>
                    <button onClick={() => removeItem(idx)} className="w-7 h-7 rounded-lg hover:bg-red-50 flex items-center justify-center text-red-400 transition-colors ms-0.5">
                      <X size={11} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Totals + Payment */}
          {cart.length > 0 && (
            <div className="px-4 pb-6 space-y-4">
              {error && (
                <div className="rounded-xl bg-red-50 border border-red-100 px-3.5 py-3 text-xs font-semibold text-red-600 flex items-start gap-2">
                  <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                  {error}
                </div>
              )}

              {borrowedBalance > 0 && (
                <label className="flex items-start gap-2.5 bg-purple-50 border border-purple-200 rounded-xl p-3 cursor-pointer">
                  <input type="checkbox" checked={useBorrowed} onChange={(e) => setUseBorrowed(e.target.checked)} className="mt-0.5 accent-purple-600 w-4 h-4" />
                  <span className="text-xs text-purple-800">
                    <span className="font-bold block">{t("borrowedBalance")}: PKR {borrowedBalance.toLocaleString()}</span>
                    {t("deductBillFromBorrowed") || "Deduct this bill from the borrowed balance?"}
                  </span>
                </label>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wide">{t("discount")} (PKR)</label>
                <input
                  type="number"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="0"
                  min="0"
                  className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all"
                />
              </div>

              {/* Expenses (e.g. Fuel charges) — print on the bill */}
              <ExpensesEditor expenses={expenses} setExpenses={setExpenses} />
              <RemainingItemsEditor items={remainingItems} setItems={setRemainingItems} />

              <div className="bg-gray-50 rounded-2xl p-3.5 space-y-2">
                <div className="flex justify-between text-xs text-gray-500">
                  <span>{t("subtotal")}</span>
                  <span className="font-semibold text-gray-700">PKR {subtotal.toLocaleString()}</span>
                </div>
                {discountVal > 0 && (
                  <div className="flex justify-between text-xs text-gray-500">
                    <span>{t("discount")}</span>
                    <span className="font-semibold text-gray-700">- PKR {discountVal.toLocaleString()}</span>
                  </div>
                )}
                {expenseItems.map((exp, i) => (
                  <div key={i} className="flex justify-between text-xs text-gray-500">
                    <span>{exp.label || t("expenses") || "Expenses"}</span>
                    <span className="font-semibold text-gray-700">+ PKR {exp.amount.toLocaleString()}</span>
                  </div>
                ))}
                {/* Only shown once there's a carried-over balance to add to it —
                    otherwise this equals Total Payable and would just repeat it. */}
                {previousBalance > 0 && (
                  <div className="flex justify-between text-xs font-bold text-gray-700 border-t border-gray-200 pt-2">
                    <span>{t("currentLoan") || "This Bill"}</span>
                    <span dir="ltr">PKR {netSubtotal.toLocaleString()}</span>
                  </div>
                )}
                {previousBalance > 0 && (
                  <div className="flex justify-between text-xs text-amber-600 font-semibold">
                    <span>Previous Balance</span>
                    <span dir="ltr">+ PKR {previousBalance.toLocaleString()}</span>
                  </div>
                )}
                <div className="border-t border-gray-200 pt-2 flex justify-between text-sm font-extrabold text-gray-900">
                  <span>{t("totalPayable")}</span>
                  <span className="text-emerald-700" dir="ltr">PKR {totalPayable.toLocaleString()}</span>
                </div>
                {borrowDeduction > 0 && (
                  <div className="flex justify-between text-xs text-purple-700 font-semibold">
                    <span>{t("paidFromBorrowed") || "Paid from Borrowed"}</span>
                    <span>- PKR {borrowDeduction.toLocaleString()}</span>
                  </div>
                )}
              </div>

              <PaymentTenders
                cashAmount={cashAmount}
                setCashAmount={setCashAmount}
                onlineAmount={onlineAmount}
                setOnlineAmount={setOnlineAmount}
                dueNow={dueNow}
                remaining={remaining}
                change={change}
              />


              <button
                onClick={handleCheckout}
                disabled={cart.length === 0 || saving}
                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed text-white rounded-2xl font-extrabold text-sm transition-all shadow-md shadow-emerald-200 active:scale-[0.98] flex items-center justify-center gap-2.5"
              >
                <CheckCircle size={18} />
                {saving ? t("processing") || "Processing…" : `${t("processPayment") || "Process Payment"} · PKR ${totalPayable.toLocaleString()}`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── Mobile Sidebar Drawer ───────────────────────────────────────── */
function MobileSidebarDrawer({ onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-72 bg-white h-full shadow-2xl overflow-y-auto animate-slide-right">
        <div className="flex items-center justify-between px-4 py-4 border-b border-gray-100">
          <span className="font-bold text-gray-800 text-sm">Menu</span>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 transition-colors"
          >
            <X size={16} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

/* ── Customer Form (shared across mobile/desktop) ────────────────── */
function CustomerForm({
  suggestionsRef, customerNameInput, handleCustomerNameChange,
  showSuggestions, setShowSuggestions, selectedCustomer,
  nameSuggestions, selectCustomer, nameError,
  activeCustomer, clearCustomerSelection,
  customerPhone, setCustomerPhone,
  customerPhone2, setCustomerPhone2,
  customerLocation, setCustomerLocation,
  walkIn, setWalkIn,
  previousBalance, error
}) {
  const { t } = useApp();
  return (
    <div className="space-y-4">
      {/* Walk-in toggle: save the bill but not the customer (casual visitors). */}
      <label className={`flex items-start gap-2.5 rounded-xl p-3 cursor-pointer border transition-colors ${walkIn ? "bg-amber-50 border-amber-200" : "bg-gray-50 border-gray-200"}`}>
        <input type="checkbox" checked={!!walkIn} onChange={(e) => setWalkIn?.(e.target.checked)} className="mt-0.5 accent-amber-600 w-4 h-4" />
        <span className="text-xs text-gray-700">
          <span className="font-bold block text-gray-800">{t("walkInCustomer") || "Walk-in customer"}</span>
          {t("walkInHint") || "Save the bill only — don't add to the customer list."}
        </span>
      </label>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-100 px-3.5 py-3 text-xs font-semibold text-red-600 flex items-start gap-2">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          {error}
        </div>
      )}

      {/* Customer Name */}
      <div ref={suggestionsRef} data-customer-suggest className="relative">
        <label className="flex items-center gap-1.5 text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wide">
          <User size={12} />
          {t("customerName")}
          {!walkIn && <span className="text-red-500 font-extrabold">*</span>}
          {walkIn && <span className="text-[10px] font-semibold text-gray-400 normal-case">({t("optional") || "optional"})</span>}
        </label>
        <input
          type="text"
          value={customerNameInput}
          onChange={(e) => handleCustomerNameChange(e.target.value)}
          onFocus={() => customerNameInput.trim() && !selectedCustomer && setShowSuggestions(true)}
          placeholder={walkIn ? (t("walkIn") || "Walk-in") : "Type customer name…"}
          className={`w-full px-3.5 py-2.5 border rounded-xl text-sm transition-all focus:outline-none focus:ring-2 ${
            nameError
              ? "border-red-300 focus:border-red-400 focus:ring-red-100 bg-red-50"
              : "border-gray-200 focus:border-emerald-500 focus:ring-emerald-100 bg-gray-50 focus:bg-white"
          }`}
        />
        {nameError && (
          <p className="text-xs text-red-500 font-medium mt-1 flex items-center gap-1">
            <AlertTriangle size={11} /> Customer name is required
          </p>
        )}

        {showSuggestions && nameSuggestions.length > 0 && (
          <div className="absolute z-20 start-0 end-0 mt-1.5 bg-white border border-gray-200 rounded-2xl shadow-xl max-h-52 overflow-y-auto scrollbar-thin">
            <p className="px-3.5 py-2 text-xs font-bold text-gray-400 border-b border-gray-100 uppercase tracking-wide">Matching customers</p>
            {nameSuggestions.map((customer) => (
              <button
                key={customer.id}
                type="button"
                onClick={() => selectCustomer(customer)}
                className="w-full text-left px-3.5 py-3 hover:bg-emerald-50 border-b border-gray-50 last:border-0 transition-colors flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gray-800 truncate">{customer.name}</p>
                  <p className="text-xs text-gray-400 mt-0.5 truncate">
                    {[customer.phone, customer.phone2, customer.location].filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
                <div className="flex-shrink-0 flex flex-col items-end gap-1">
                  {customer.remainingLoan > 0 && (
                    <span className="text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-lg flex items-center gap-1">
                      <CreditCard size={10} /> {t("loan") || "Loan"}
                    </span>
                  )}
                  {Number(customer.borrowedBalance || 0) > 0 && (
                    <span className="text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded-lg flex items-center gap-1">
                      <Wallet size={10} /> {t("borrowed") || "Borrowed"}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}

        {showSuggestions && customerNameInput.trim() && nameSuggestions.length === 0 && !selectedCustomer && (
          <div className="absolute z-20 start-0 end-0 mt-1.5 bg-white border border-gray-200 rounded-2xl shadow-xl px-3.5 py-3 text-xs text-gray-500">
            No matching customers — new customer will be created.
          </div>
        )}
      </div>

      {/* Selected customer badge */}
      {activeCustomer && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-emerald-600 rounded-xl flex items-center justify-center flex-shrink-0">
              <User size={14} className="text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-emerald-700 uppercase tracking-wide">Selected</p>
              <p className="text-sm font-bold text-gray-900 truncate">{activeCustomer.name}</p>
              {(activeCustomer.phone || activeCustomer.phone2 || activeCustomer.location) && (
                <p className="text-xs text-gray-500 truncate">{[activeCustomer.phone, activeCustomer.phone2, activeCustomer.location].filter(Boolean).join(" · ")}</p>
              )}
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {Number(activeCustomer.remainingLoan || 0) > 0 && (
                  <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-2 py-0.5 rounded-md">
                    {t("loan") || "Loan"}: PKR {Number(activeCustomer.remainingLoan).toLocaleString()}
                  </span>
                )}
                {Number(activeCustomer.borrowedBalance || 0) > 0 && (
                  <span className="text-[10px] font-bold bg-purple-100 text-purple-700 px-2 py-0.5 rounded-md">
                    {t("borrowed") || "Borrowed"}: PKR {Number(activeCustomer.borrowedBalance).toLocaleString()}
                  </span>
                )}
              </div>
            </div>
          </div>
          <button onClick={clearCustomerSelection} className="text-xs font-bold text-red-400 hover:text-red-500 flex-shrink-0">
            Remove
          </button>
        </div>
      )}

      {/* Phone numbers + Location */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-bold text-gray-500 mb-1.5 uppercase tracking-wide">{t("phone")}</label>
          <input
            type="tel"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="Optional"
            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-gray-500 mb-1.5 uppercase tracking-wide">{t("phone2")}</label>
          <input
            type="tel" value={customerPhone2} onChange={(e) => setCustomerPhone2(e.target.value)}
            placeholder={t("optional")}
            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-gray-500 mb-1.5 uppercase tracking-wide flex items-center gap-1">
            <MapPin size={10} /> {t("location")}
          </label>
          <input
            type="text"
            value={customerLocation}
            onChange={(e) => setCustomerLocation(e.target.value)}
            placeholder="City / Area"
            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all"
          />
        </div>
      </div>

      {/* Loan warning */}
      {previousBalance > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5">
          <AlertTriangle size={15} className="text-amber-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-bold text-amber-800">Outstanding Balance</p>
            <p className="text-xs text-amber-700 mt-0.5">
              This customer has PKR {previousBalance.toLocaleString()} remaining loan.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Main Component ───────────────────────────────────────────────── */
function POSBilling() {
  const { t, products, customers, processSale, setProductUnitPrice, addProductPurchase, editProductPurchase, deleteProductPurchase, addCustomer, recordCustomerBorrow, isLoading, storeInfo, printerSettings, language, showError, showSuccess } = useApp();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // POS is mounted under both /employee and /admin — keep in-page links on the
  // same base so the return shortcut works for either role.
  const basePath = location.pathname.startsWith("/admin") ? "/admin" : "/employee";
  const isRTL = language === "ur";
  const [cart, setCart, clearCart] = usePersistedCart(products, !isLoading);
  const [query, setQuery] = useState("");
  const [productCategory, setProductCategory] = useState("");
  const [productLimit, setProductLimit] = useState(PRODUCT_RESULT_LIMIT);
  const [popupProduct, setPopupProduct] = useState(null);
  // A product missing from the catalogue mid-sale shouldn't cost the cashier
  // the sale-in-progress: this opens the same product form Admin uses, right
  // over the POS, and lands straight in the Add-to-Cart popup on save.
  const [showAddProduct, setShowAddProduct] = useState(false);
  // Held by id, not by object: the sheet writes through to the product, so a
  // captured snapshot would keep showing the history as it was before the edit.
  const [purchaseProductId, setPurchaseProductId] = useState(null);
  const [newProductName, setNewProductName] = useState("");
  const [savingProduct, setSavingProduct] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [borrowedLenders, setBorrowedLenders] = useState([]);
  const searchRef = useRef(null);

  // Load Borrowed-Loans lenders (people the store owes) so they can be billed in
  // the POS and have the bill deducted from what we owe them.
  const loadLenders = async () => {
    try {
      const loans = await fetchBorrowedLoans();
      setBorrowedLenders(
        loans
          .filter((l) => Number(l.remainingAmount) > 0)
          .map((l) => ({
            id: `BL:${l.id}`,
            loanId: l.id,
            name: l.lenderName,
            phone: l.phone || "",
            phone2: l.phone2 || "",
            location: "",
            remainingLoan: 0,
            borrowedBalance: Number(l.remainingAmount) || 0,
            isLender: true
          }))
      );
    } catch {
      setBorrowedLenders([]);
    }
  };
  useEffect(() => { loadLenders(); }, []);

  // Mobile UI state
  const [showMobileCart, setShowMobileCart] = useState(false);
  const [showMobileSidebar, setShowMobileSidebar] = useState(false);
  const [mobileCustomerOpen, setMobileCustomerOpen] = useState(false);

  // Customer fields
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerNameInput, setCustomerNameInput] = useState("");
  const [customerLocation, setCustomerLocation] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerPhone2, setCustomerPhone2] = useState("");
  const [editProductId, setEditProductId] = useState(null);
  const [includeOutOfStock, setIncludeOutOfStock] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [nameError, setNameError] = useState(false);

  // Payment
  // Settled as amounts per tender, so any cash/online/loan split works.
  const [cashAmount, setCashAmount] = useState("");
  const [onlineAmount, setOnlineAmount] = useState("");
  const [discountInput, setDiscountInput] = useState("");
  const [expenses, setExpenses] = useState([emptyExpense()]);
  const [remainingItems, setRemainingItems] = useState(() => {
    try { return normalizeRemainingItems(JSON.parse(localStorage.getItem("pos_remaining_items") || "[]")); } catch { return []; }
  });
  useEffect(() => {
    localStorage.setItem("pos_remaining_items", JSON.stringify(remainingItems));
  }, [remainingItems]);
  const [useBorrowed, setUseBorrowed] = useState(false);
  // Walk-in / one-time buyer: the bill is still saved, but no customer record is
  // created (avoids polluting the customer list with hundreds of casual visitors).
  const [walkIn, setWalkIn] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [completedReceipt, setCompletedReceipt] = useState(null);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  // Overpayment ("change") handling: when the customer hands over more than
  // the bill total, offer to keep the extra as store credit against their
  // account (via recordCustomerBorrow) instead of always handing back cash.
  // Null once resolved (or when there's nothing to resolve for this sale).
  const [pendingChange, setPendingChange] = useState(null);
  const [changeOutcome, setChangeOutcome] = useState(null); // 'cash' | 'credit' | null
  const [changeSaving, setChangeSaving] = useState(false);
  const [changeError, setChangeError] = useState(null);
  const [changeNewCustomerName, setChangeNewCustomerName] = useState("");
  const [editingBill, setEditingBill] = useState(false);
  const [generatingBill, setGeneratingBill] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const suggestionsRef = useRef(null);

  const nameSuggestions = useMemo(() => {
    const q = customerNameInput.trim().toLowerCase();
    if (!q || selectedCustomer) return [];
    const priority = (c) => (Number(c.remainingLoan) > 0 || Number(c.borrowedBalance) > 0 ? 1 : 0);
    // Merge real customers with Borrowed-Loans lenders so both are billable.
    return [...customers, ...borrowedLenders]
      .filter((c) => (c.name || "").toLowerCase().includes(q) || (c.phone || "").toLowerCase().includes(q) || (c.phone2 || "").toLowerCase().includes(q))
      .sort((a, b) => {
        const diff = priority(b) - priority(a);
        return diff !== 0 ? diff : (a.name || "").localeCompare(b.name || "");
      });
  }, [customerNameInput, customers, borrowedLenders, selectedCustomer]);

  const activeCustomer = selectedCustomer;
  const previousBalance = activeCustomer?.remainingLoan || 0;
  const borrowedBalance = activeCustomer?.borrowedBalance || 0;

  // Ranked rather than merely filtered, and memoized — this used to re-run on
  // every render (every keystroke, every cart change) over the whole catalogue.
  // Ranking is what makes Enter-to-add trustworthy: the item the cashier meant
  // is reliably first, so they never look at the list.
  const purchaseProduct = useMemo(
    () => products.find((p) => p.id === purchaseProductId) || null,
    [products, purchaseProductId]
  );

  const productCategories = useMemo(() => [...new Set(products.map((product) => product.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [products]);
  const filteredProducts = useMemo(() => {
    const inStock = products.filter((p) => (!productCategory || p.category === productCategory) && (includeOutOfStock || kindStock(p, "piece") > 0 || kindStock(p, "cotton") > 0));
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return inStock;
    return inStock
      .map((product) => ({ product, score: matchScore(product, tokens) }))
      .filter((entry) => entry.score !== null)
      .sort((a, b) => a.score - b.score || a.product.name.localeCompare(b.product.name))
      .map((entry) => entry.product);
  }, [products, query, includeOutOfStock, productCategory]);

  // Cap what we render so a large catalogue can't bog the list down. With
  // ranking the answer is in the first few rows, so this is never reached in
  // practice while searching.
  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, productLimit),
    [filteredProducts, productLimit]
  );

  // Keyboard-first add flow: type to search, arrow keys to move, Enter to open
  // the highlighted product. Without a barcode scanner this is the only fast
  // path, so it has to work without the cashier ever reaching for the mouse.
  const [highlightIndex, setHighlightIndex] = useState(0);
  const productListRef = useRef(null);

  useEffect(() => {
    setHighlightIndex(0);
    setProductLimit(PRODUCT_RESULT_LIMIT);
  }, [query, includeOutOfStock, productCategory]);

  useEffect(() => {
    if (document.activeElement !== searchRef.current) return;
    const row = productListRef.current?.querySelector(`[data-product-index="${highlightIndex}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [highlightIndex]);

  const handleSearchKeyDown = (e) => {
    // Ctrl/Cmd+Enter is checkout and is handled globally — don't swallow it.
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIndex((index) => Math.max(0, Math.min(index + 1, visibleProducts.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex((index) => Math.max(index - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const product = visibleProducts[highlightIndex];
      // Opens the quantity/weight popup rather than adding blind: groceries
      // are sold by weight often enough that a silent "add 1" would be wrong.
      if (product && (kindStock(product, "piece") > 0 || kindStock(product, "cotton") > 0)) setPopupProduct(product);
    }
  };

  useEffect(() => {
    // CustomerForm is rendered twice (mobile + desktop), so a single ref can't
    // cover both instances. Match by a data attribute present on both so a tap
    // inside either suggestions box doesn't close it before the click fires.
    const handleClickOutside = (e) => {
      if (!e.target.closest?.("[data-customer-suggest]")) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  // Lock body scroll when a drawer is open on mobile
  useEffect(() => {
    const isOpen = showMobileCart || showMobileSidebar || !!popupProduct;
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [showMobileCart, showMobileSidebar, popupProduct]);

  // Live clock for the top bar
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Keyboard shortcuts: "/" focuses search, Ctrl/Cmd+Enter checks out,
  // Esc clears the search box.
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select";
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        if (editProductId) return;
        e.preventDefault();
        handleCheckout();
      } else if (e.key === "Escape" && document.activeElement === searchRef.current) {
        setQuery("");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, customerNameInput, customerPhone, customerPhone2, customerLocation, cashAmount, onlineAmount, discountInput, expenses, useBorrowed, activeCustomer, walkIn, editProductId]);

  const addToCart = (product, category, quantity = 1, kind = "piece", opts = {}) => {
    setCart((prev) => {
      // Weighed / manual-price lines are unique — never merge them.
      if (opts.manualUnitPrice != null) {
        return [...prev, {
          product, quantity, category, kind,
          manualUnitPrice: opts.manualUnitPrice,
          measureLabel: opts.measureLabel,
          lineId: `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        }];
      }
      const match = (i) => i.product.id === product.id && i.category === category && (i.kind || "piece") === kind && i.manualUnitPrice == null;
      const existing = prev.find(match);
      if (existing) {
        return prev.map((i) =>
          match(i) ? { ...i, quantity: Math.min(i.quantity + quantity, kindStock(i.product, kind)) } : i
        );
      }
      return [...prev, { product, quantity, category, kind }];
    });
  };

  // Same write admin/Products.jsx does when creating a product — kept here so
  // a product missing mid-sale can be added without leaving the till. Builds
  // the normalized product locally (rather than waiting on the products
  // listener to catch up) so it can be handed straight to the add-to-cart
  // popup.
  const handleCreateProduct = async (data) => {
    setSavingProduct(true);
    try {
      // purchasesRemovedIds is the form's bookkeeping, not a product field.
      const { purchasesRemovedIds: _ignored, ...fields } = data;
      const payload = { ...fields, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
      const ref = await addDoc(collection(db, "products"), payload);
      const newProduct = productFromDoc(ref.id, fields);
      showSuccess?.("Product added");
      setShowAddProduct(false);
      setQuery("");
      setPopupProduct(newProduct);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not add the product.";
      showError?.(message);
    } finally {
      setSavingProduct(false);
    }
  };

  const updateQty = (idx, delta) => {
    setCart((prev) =>
      prev
        .map((item, i) =>
          i === idx ? { ...item, quantity: Math.min(Math.max(item.quantity + delta, 0), kindStock(item.product, item.kind || "piece")) } : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const removeItem = (idx) => setCart((prev) => prev.filter((_, i) => i !== idx));

  const selectCustomer = (customer) => {
    setSelectedCustomer(customer);
    setCustomerNameInput(customer.name);
    setCustomerPhone(customer.phone || "");
    setCustomerPhone2(customer.phone2 || "");
    setCustomerLocation(customer.location || "");
    setShowSuggestions(false);
    setNameError(false);
  };

  const clearCustomerSelection = () => {
    setSelectedCustomer(null);
    setCustomerNameInput("");
    setCustomerPhone("");
    setCustomerPhone2("");
    setCustomerLocation("");
  };

  const handleCustomerNameChange = (value) => {
    setCustomerNameInput(value);
    setSelectedCustomer(null);
    setShowSuggestions(true);
    setNameError(false);
    if (!value.trim()) { setCustomerPhone(""); setCustomerPhone2(""); }
  };

  const subtotal = cart.reduce((sum, item) => sum + lineUnitPrice(item) * item.quantity, 0);
  const discountVal = Math.max(0, Number(discountInput) || 0);
  // Only rows with a positive amount count; labels default to "Expenses".
  const expenseItems = normalizeExpenses(expenses);
  const expenseVal = expenseItems.reduce((sum, e) => sum + e.amount, 0);
  const netSubtotal = Math.max(0, subtotal - discountVal) + expenseVal;
  const totalPayable = netSubtotal + previousBalance;
  // F5 — amount that can be settled from the customer's borrowed balance
  const borrowDeduction = useBorrowed ? Math.min(borrowedBalance, totalPayable) : 0;
  const cashPaid = Number(cashAmount) || 0;
  const onlinePaid = Number(onlineAmount) || 0;
  const paid = cashPaid + onlinePaid;
  const effectivePaid = paid + borrowDeduction;
  // What the customer still has to cover after any store credit is applied —
  // that's the figure the tender presets divide up, not the gross total.
  const dueNow = Math.max(0, totalPayable - borrowDeduction);
  const remaining = Math.max(0, totalPayable - effectivePaid);
  const change = Math.max(0, effectivePaid - totalPayable);
  const itemCount = cart.length;

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    const isLender = Boolean(activeCustomer?.isLender);
    // A walk-in sale is saved as a bill only — no customer record. It also
    // doesn't need a name (defaults to "Walk-in"); a saved customer still does.
    const walkInSale = walkIn && !isLender && !activeCustomer;
    if (!walkInSale && !isLender && !customerNameInput.trim()) {
      setNameError(true);
      setMobileCustomerOpen(true);
      // On mobile, close cart drawer to show the name error in the customer form
      setShowMobileCart(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const receipt = await processSale({
        items: cart,
        remainingItems: normalizeRemainingItems(remainingItems),
        customerId: (isLender || walkInSale) ? "" : (activeCustomer?.id || ""),
        customerName: activeCustomer?.name || customerNameInput.trim() || (walkInSale ? (t("walkIn") || "Walk-in") : ""),
        customerPhone: customerPhone.trim(),
        customerPhone2: customerPhone2.trim(),
        customerLocation: customerLocation.trim(),
        cashPaid,
        onlinePaid,
        discount: discountVal,
        expenses: expenseItems,
        // Legacy single-expense fields kept for back-compat with older readers.
        expense: expenseVal,
        expenseLabel: expenseItems.length === 1 ? (expenseItems[0].label || "Expenses") : "Expenses",
        borrowDeduction,
        // For a Borrowed-Loans lender, the borrowed source is their loan's
        // remaining amount and we must NOT create a duplicate customer record.
        borrowSource: isLender ? "lender" : "customer",
        borrowAvailable: borrowedBalance,
        // Skip saving a customer for lenders AND one-time walk-ins.
        skipCustomerSave: isLender || walkInSale,
        tax: 0
      });

      // Record the deduction as a repayment against the lender's borrowed loan.
      if (isLender && borrowDeduction > 0) {
        await addRepayment(activeCustomer.loanId, {
          amount: borrowDeduction,
          date: new Date().toISOString().split("T")[0],
          note: `Bill #${receipt.billNumber ?? receipt.id}`
        });
        loadLenders();
      }

      const receiptRecord = buildReceiptRecord(receipt, {
        previousBalance,
        paymentMethod: "cash",
        discount: discountVal,
        tax: 0
      });

      setCompletedReceipt(receiptRecord);
      setPaymentSuccess(true);
      setShowReceiptModal(false);
      setShowMobileCart(false);

      // Offer to bank the overpayment as store credit rather than assuming
      // it's always handed back as cash. Doesn't apply to Borrowed-Loans
      // lenders — they're settled through their own loan record, not a
      // customer's borrowedBalance.
      setChangeOutcome(null);
      setChangeError(null);
      if (!isLender && receipt.change > 0) {
        setPendingChange({
          amount: receipt.change,
          billNumber: receipt.billNumber,
          customerId: walkInSale ? "" : receipt.customerId,
          isWalkIn: walkInSale,
          name: receipt.customerName,
          phone: receipt.customerPhone,
          phone2: receipt.customerPhone2,
          location: receipt.customerLocation
        });
        setChangeNewCustomerName(walkInSale ? "" : receipt.customerName);
      } else {
        setPendingChange(null);
      }

      clearCart();
      clearCustomerSelection();
      setCashAmount(""); setOnlineAmount("");
      setDiscountInput("");
      setExpenses([emptyExpense()]);
      setRemainingItems([]);
      setUseBorrowed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to process payment.");
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateBill = async () => {
    if (!completedReceipt) return;
    setGeneratingBill(true);
    setError(null);
    try {
      const saved = await saveReceipt(completedReceipt);
      setCompletedReceipt(buildReceiptRecord(saved, { generatedAt: saved.generatedAt || new Date().toISOString() }));
      setShowReceiptModal(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to generate receipt.");
    } finally {
      setGeneratingBill(false);
    }
  };

  const handleNewBill = () => {
    setPaymentSuccess(false);
    setCompletedReceipt(null);
    setShowReceiptModal(false);
    setPendingChange(null);
    setChangeOutcome(null);
    setChangeError(null);
  };

  // Give the extra amount back as cash, like before — no record kept beyond
  // what the receipt already shows in its "Change" field.
  const handleGiveChangeAsCash = () => {
    setPendingChange(null);
    setChangeOutcome("cash");
  };

  // Keep the extra amount as store credit against the customer's account.
  // Walk-ins have no customer record yet, so one is created first (using the
  // name typed into the popup) and the credit is attached to it.
  const handleSaveChangeAsCredit = async () => {
    if (!pendingChange) return;
    setChangeSaving(true);
    setChangeError(null);
    try {
      let customerId = pendingChange.customerId;
      if (pendingChange.isWalkIn) {
        const name = changeNewCustomerName.trim();
        if (!name) throw new Error("Enter the customer's name to save this as credit.");
        const created = await addCustomer({
          name,
          phone: pendingChange.phone,
          phone2: pendingChange.phone2,
          location: pendingChange.location
        });
        customerId = created.id;
      }
      await recordCustomerBorrow(customerId, {
        amount: pendingChange.amount,
        notes: `Overpayment on Bill #${pendingChange.billNumber ?? ""}`.trim()
      });
      setPendingChange(null);
      setChangeOutcome("credit");
    } catch (err) {
      setChangeError(err instanceof Error ? err.message : "Unable to save this as credit.");
    } finally {
      setChangeSaving(false);
    }
  };

  const customerFormProps = {
    suggestionsRef, customerNameInput, handleCustomerNameChange,
    showSuggestions, setShowSuggestions, selectedCustomer,
    nameSuggestions, selectCustomer, nameError,
    activeCustomer, clearCustomerSelection,
    customerPhone, setCustomerPhone,
    customerPhone2, setCustomerPhone2,
    customerLocation, setCustomerLocation,
    walkIn, setWalkIn,
    previousBalance, error
  };

  return (
    <>
      <style>{`
        .pos-root { font-family: var(--font-sans); }
        .pos-product-list { container-type: inline-size; }
        .pos-list-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(140px, 0.7fr) auto;
          align-items: center;
          gap: 12px;
          padding: 12px;
        }
        .pos-list-row bdi { overflow-wrap: anywhere; }
        @container (max-width: 640px) {
          .pos-list-row {
            grid-template-columns: minmax(0, 1fr) 120px;
            grid-template-areas: "name actions" "rates actions";
            gap: 6px 10px;
          }
          .pos-list-name { grid-area: name; }
          .pos-list-rates { grid-area: rates; }
          .pos-list-actions { grid-area: actions; }
          .pos-list-add-label { display: none; }
          .pos-list-actions > button:first-child { width: 40px; padding-inline: 0; }
        }
        .scrollbar-thin::-webkit-scrollbar { width: 4px; }
        .scrollbar-thin::-webkit-scrollbar-track { background: transparent; }
        .scrollbar-thin::-webkit-scrollbar-thumb { background: var(--color-gray-200); border-radius: 99px; }
        @keyframes slide-up {
          from { transform: translateY(100%); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
        @keyframes slide-right {
          from { transform: translateX(-100%); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
        .animate-slide-up { animation: slide-up 0.28s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
        .animate-slide-right { animation: slide-right 0.26s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
      `}</style>

      <div className="pos-root bg-gray-50 min-h-screen overflow-x-hidden">

        {/* ── Mobile Top Bar (hidden on lg+) ──────────────────── */}
        <div className="lg:hidden sticky top-0 z-30 glass-bar border-b border-white/40 shadow-sm px-4 py-3 flex items-center justify-between">
          <h1 className="text-base font-extrabold text-gray-900 tracking-tight">{t("posBilling")}</h1>
          <button
            onClick={() => navigate(`${basePath}/returns`)}
            className="flex items-center gap-1.5 text-xs font-bold text-amber-700 bg-amber-50 px-2.5 py-1.5 rounded-lg"
          >
            <Undo2 size={13} /> {t("returns")}
          </button>
        </div>

        {/* ── Main Layout ─────────────────────────────────────── */}
        <div className="flex flex-col lg:flex-row lg:gap-4 lg:p-4 lg:min-h-screen">

          {/* ── Left / Main Column ──────────────────────────── */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 px-3 pt-3 pb-24 lg:p-0 lg:pb-0">

            {/* Desktop Top Bar (hidden on mobile) */}
            <div className="hidden lg:flex items-center justify-between mb-4 flex-shrink-0">
              <div>
                <h1 className="text-2xl font-extrabold text-gray-900 tracking-tight">{t("posBilling")}</h1>
                <p className="text-xs text-gray-400 font-medium mt-0.5">{filteredProducts.length} {t("availableProducts")}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 glass-chip px-3 py-1.5 rounded-xl">
                  <User size={13} /> {profile?.name || t("cashier") || "Cashier"}
                </span>
                <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 glass-chip px-3 py-1.5 rounded-xl" dir="ltr">
                  <Clock size={13} /> {now.toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" })}
                </span>
                <button
                  onClick={() => navigate(`${basePath}/returns`)}
                  className="flex items-center gap-1.5 text-xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-1.5 rounded-xl transition-colors"
                  title="Returns"
                >
                  <Undo2 size={13} /> {t("returns")}
                </button>
                {itemCount > 0 && (
                  <div className="flex items-center gap-1.5 bg-emerald-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl shadow-md shadow-emerald-200">
                    <ShoppingCart size={13} />
                    {itemCount} item{itemCount !== 1 ? "s" : ""}
                  </div>
                )}
              </div>
            </div>

            {/* Mobile: Customer form section */}
            <div className="lg:hidden mb-3">
              <section className="bg-white rounded-2xl border border-gray-200 shadow-sm">
                <button type="button" onClick={() => setMobileCustomerOpen((open) => !open)} aria-expanded={mobileCustomerOpen} aria-controls="pos-mobile-customer" className="flex min-h-16 w-full items-center gap-3 p-4 text-start">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-600"><User size={18} /></span>
                  <span className="min-w-0 flex-1"><span className="block text-[11px] font-semibold text-gray-500">{t("posCustomerDetails")}</span><span className={`block truncate text-sm font-bold ${nameError ? "text-red-700" : "text-gray-900"}`}>{walkIn ? t("walkIn") : customerNameInput || t("posChooseCustomer")}</span></span>
                  <ChevronRight size={18} className={`shrink-0 text-gray-500 transition-transform ${mobileCustomerOpen ? "rotate-90" : ""}`} />
                </button>
                <div id="pos-mobile-customer" hidden={!mobileCustomerOpen} className="border-t border-gray-100 p-4"><CustomerForm {...customerFormProps} /></div>
              </section>
            </div>

            <div className="sticky top-[60px] z-20 -mx-1 mb-3 bg-gray-50/95 px-1 py-2 backdrop-blur-sm lg:static lg:mx-0 lg:p-0">
            {/* Search bar */}
            <div className="relative flex-shrink-0 mb-3">
              <Search size={16} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                ref={searchRef}
                type="text"
                aria-label={t("searchProducts")}
                autoComplete="off"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t("posSearchPlaceholder")}
                className="w-full ps-10 pe-12 py-3 bg-white border border-gray-200 rounded-2xl text-base focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none shadow-sm"
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  aria-label={t("clearSearch")}
                  className="absolute end-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl flex items-center justify-center text-gray-500 hover:bg-gray-100"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {productCategories.length > 0 && <div className="mb-2 flex gap-2 overflow-x-auto overscroll-x-contain pb-1" aria-label={t("category")}>
              {["", ...productCategories].map((category) => <button key={category} type="button" onClick={() => setProductCategory(category)} aria-pressed={productCategory === category} className={`min-h-11 shrink-0 rounded-xl border px-4 text-sm font-bold transition-colors ${productCategory === category ? "border-emerald-700 bg-emerald-700 text-white" : "border-gray-200 bg-white text-gray-600 hover:border-emerald-300"}`}>{category || t("all")}</button>)}
            </div>}
            <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-gray-600" aria-live="polite">{filteredProducts.length} {t("availableProducts")}</p>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-gray-600">
              <input type="checkbox" checked={includeOutOfStock} onChange={(e) => setIncludeOutOfStock(e.target.checked)} className="accent-emerald-600" />
              {t("includeOutOfStock")}
            </label>
            </div>
            <p className="hidden lg:block text-[11px] text-gray-500">{t("posKeyboardHint")}</p>
            </div>

            {/* Product list */}
            <div ref={productListRef} className="pos-product-list min-w-0 divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white lg:flex-1 lg:overflow-y-auto scrollbar-thin">
              {filteredProducts.length === 0 ? (
                <div className="col-span-full flex flex-col items-center justify-center py-20 text-center">
                  <div className="w-16 h-16 bg-gray-100 rounded-3xl flex items-center justify-center mb-3">
                    <Package size={28} className="text-gray-300" />
                  </div>
                  <p className="font-semibold text-gray-400">{t("noProductsFound") || "No products found"}</p>
                  <p className="text-sm text-gray-300 mt-1">{t("tryDifferentSearch") || "Try a different search"}</p>
                  {query.trim() && (
                    <button
                      onClick={() => { setNewProductName(query.trim()); setShowAddProduct(true); }}
                      className="mt-4 flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-sm shadow-emerald-200 transition-all"
                    >
                      <PackagePlus size={15} />
                      Add "{query.trim()}" as a new product
                    </button>
                  )}
                </div>
              ) : (
                visibleProducts.map((product, index) => {
                  const outOfStock = kindStock(product, "piece") <= 0 && kindStock(product, "cotton") <= 0;
                  const inCart = cart.some((item) => item.product.id === product.id);
                  return <article
                    key={product.id}
                    data-product-index={index}
                    onMouseEnter={() => setHighlightIndex(index)}
                    dir={language === "ur" ? "rtl" : "ltr"}
                    className={`pos-list-row transition-colors ${index === highlightIndex ? "bg-emerald-50/70" : "hover:bg-gray-50"}`}
                  >
                    <div className="pos-list-name min-w-0">
                      <div className="flex items-start gap-2">
                        <h2 className="min-w-0 break-words text-sm font-bold leading-relaxed text-gray-900">{product.name}</h2>
                        {inCart && <span className="shrink-0 text-emerald-700" title={t("posInCart")} aria-label={t("posInCart")}><CheckCircle size={15} /></span>}
                      </div>
                      {[product.company, product.flavor].filter(Boolean).length > 0 && <p className="mt-0.5 break-words text-xs text-gray-500">{[product.company, product.flavor].filter(Boolean).join(" · ")}</p>}
                    </div>
                    <div className="pos-list-rates min-w-0 space-y-2" aria-label={t("stock")}>
                      {[
                        { kind: "piece", unit: product.unit || t("piece"), rate: product.standardPrice },
                        { kind: "cotton", unit: product.subUnit || t("cotton"), rate: product.standardCottonPrice },
                      ].filter(({ kind, rate }) => kind === "piece" || kindStock(product, kind) > 0 || rate > 0 || product.premiumCottonPrice > 0 || product.goldCottonPrice > 0).map(({ kind, unit, rate }) => {
                        const stock = kindStock(product, kind);
                        return <div key={kind} className="min-w-0">
                          <p className="flex flex-wrap items-baseline gap-x-1 text-xs font-bold text-gray-900"><bdi dir="ltr">PKR {Number(rate || 0).toLocaleString()}</bdi><span className="break-words text-[11px] font-medium text-gray-500">/ {unit}</span></p>
                          <p className={`break-words text-[11px] leading-relaxed ${stock <= 0 ? "text-red-700" : stock <= 5 ? "text-amber-700" : "text-gray-500"}`}>{stock <= 0 ? t("outOfStock") : `${t("stock")}: ${formatQty(stock)} ${unit}`}</p>
                        </div>;
                      })}
                    </div>
                    <div className="pos-list-actions flex items-center justify-end gap-1">
                      <button type="button" onClick={() => setPopupProduct(product)} disabled={outOfStock} aria-label={`${t("addToCart")}: ${product.name}`} title={outOfStock ? t("outOfStock") : t("addToCart")} className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500">
                        <Plus size={17} className="shrink-0" /><span className="pos-list-add-label">{outOfStock ? t("outOfStock") : t("addToCart")}</span>
                      </button>
                      <button type="button" onClick={() => setEditProductId(product.id)} title={t("editProduct")} aria-label={`${t("editProduct")}: ${product.name}`} className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"><Pencil size={16} /></button>
                      <button type="button" onClick={() => setPurchaseProductId(product.id)} title={t("posPurchaseCost")} aria-label={`${t("posPurchaseCost")}: ${product.name}`} className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"><Wallet size={16} /></button>
                    </div>
                  </article>;
                })
              )}
              {filteredProducts.length > visibleProducts.length && <button type="button" onClick={() => setProductLimit((limit) => limit + PRODUCT_RESULT_LIMIT)} className="col-span-full min-h-12 rounded-xl border border-gray-200 bg-white px-4 text-sm font-bold text-emerald-800 hover:bg-emerald-50">{t("posShowMore")} · {visibleProducts.length} / {filteredProducts.length}</button>}

              {filteredProducts.length > 0 && query.trim() && (
                <button
                  onClick={() => { setNewProductName(query.trim()); setShowAddProduct(true); }}
                  className="col-span-full w-full flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold text-emerald-600 hover:text-emerald-700 transition-colors"
                >
                  <PackagePlus size={13} />
                  Can't find it? Add "{query.trim()}" as a new product
                </button>
              )}
            </div>
          </div>

          {/* ── Right: Desktop Cart + Customer + Payment ──────── */}
          <div className="hidden lg:flex w-[380px] xl:w-[420px] flex-col gap-3 flex-shrink-0">

            {/* Cart */}
            <div className="glass-card rounded-2xl flex flex-col" style={{ maxHeight: "40vh" }}>
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 bg-emerald-50 rounded-xl flex items-center justify-center">
                    <ShoppingCart size={15} className="text-emerald-600" />
                  </div>
                  <span className="font-bold text-gray-800 text-sm">Cart</span>
                  {itemCount > 0 && (
                    <span className="bg-emerald-600 text-white text-xs font-extrabold w-5 h-5 rounded-full flex items-center justify-center">
                      {itemCount}
                    </span>
                  )}
                </div>
                {cart.length > 0 && (
                  <button onClick={() => { clearCart(); setRemainingItems([]); }} className="text-xs text-red-400 hover:text-red-500 font-bold transition-colors">
                    {t("clearAll") || "Clear all"}
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-2">
                {cart.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <ShoppingBag size={28} className="text-gray-200 mb-2" />
                    <p className="text-xs font-semibold text-gray-400">{t("emptyCart")}</p>
                    <p className="text-xs text-gray-300 mt-0.5">{t("addProductsToStart")}</p>
                  </div>
                ) : (
                  cart.map((item, idx) => (
                    <div key={item.lineId || `${item.product.id}-${item.category}-${item.kind || "piece"}`} className="flex items-center gap-3 p-2.5 bg-gray-50 rounded-xl group">
                      <div className={`w-1 h-10 rounded-full flex-shrink-0 bg-gradient-to-b ${CAT_CONFIG[item.category].gradient}`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-gray-800 truncate leading-tight">
                          {item.product.name}
                          <span className="ml-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1 py-0.5">{KIND_LABEL[item.kind || "piece"]}</span>
                        </p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          <span className={`font-semibold ${CAT_CONFIG[item.category].color}`}>{CAT_CONFIG[item.category].label}</span>
                          {" · "}{item.measureLabel ? `${item.measureLabel} · PKR ${(lineUnitPrice(item) * item.quantity).toLocaleString()}` : `PKR ${lineUnitPrice(item).toLocaleString()} × ${item.quantity}`}
                        </p>
                      </div>
                      <p className="text-xs font-extrabold text-gray-900 flex-shrink-0">
                        PKR {(lineUnitPrice(item) * item.quantity).toLocaleString()}
                      </p>
                      <div className="flex items-center gap-0.5 flex-shrink-0">
                        <button onClick={() => updateQty(idx, -1)} className="w-6 h-6 bg-white border border-gray-200 rounded-lg flex items-center justify-center text-gray-600 hover:bg-gray-100 transition-colors">
                          <Minus size={10} />
                        </button>
                        <span className="w-5 text-center text-xs font-bold text-gray-800">{formatQty(item.quantity)}</span>
                        <button onClick={() => updateQty(idx, 1)} className="w-6 h-6 bg-white border border-gray-200 rounded-lg flex items-center justify-center text-gray-600 hover:bg-gray-100 transition-colors">
                          <Plus size={10} />
                        </button>
                        <button onClick={() => removeItem(idx)} className="w-6 h-6 rounded-lg hover:bg-red-50 flex items-center justify-center text-red-400 transition-colors ms-0.5">
                          <X size={10} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Customer + Payment */}
            <div className="glass-card rounded-2xl p-4 space-y-4 flex-shrink-0">
              <CustomerForm {...customerFormProps} />

              {/* F5 — borrowed balance banner */}
              {borrowedBalance > 0 && (
                <label className="flex items-start gap-2.5 bg-purple-50 border border-purple-200 rounded-xl p-3 cursor-pointer">
                  <input type="checkbox" checked={useBorrowed} onChange={(e) => setUseBorrowed(e.target.checked)} className="mt-0.5 accent-purple-600 w-4 h-4" />
                  <span className="text-xs text-purple-800">
                    <span className="font-bold flex items-center gap-1"><Wallet size={12} /> {t("borrowedBalance")}: PKR {borrowedBalance.toLocaleString()}</span>
                    {t("deductBillFromBorrowed") || "Deduct this bill from the borrowed balance?"}
                  </span>
                </label>
              )}

              {/* Discount */}
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wide flex items-center gap-1"><Percent size={11} /> {t("discount")} (PKR)</label>
                <input
                  type="number"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="0"
                  min="0"
                  className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none text-sm bg-gray-50 focus:bg-white transition-all"
                />
              </div>

              {/* Expenses */}
              <ExpensesEditor expenses={expenses} setExpenses={setExpenses} />
              <RemainingItemsEditor items={remainingItems} setItems={setRemainingItems} />

              {/* Totals */}
              <div className="bg-gray-50 rounded-2xl p-3.5 space-y-2">
                <div className="flex justify-between text-xs text-gray-500">
                  <span>{t("subtotal")}</span>
                  <span className="font-semibold text-gray-700">PKR {subtotal.toLocaleString()}</span>
                </div>
                {discountVal > 0 && (
                  <div className="flex justify-between text-xs text-gray-500">
                    <span>{t("discount")}</span>
                    <span className="font-semibold text-gray-700">- PKR {discountVal.toLocaleString()}</span>
                  </div>
                )}
                {expenseItems.map((exp, i) => (
                  <div key={i} className="flex justify-between text-xs text-gray-500">
                    <span>{exp.label || t("expenses") || "Expenses"}</span>
                    <span className="font-semibold text-gray-700">+ PKR {exp.amount.toLocaleString()}</span>
                  </div>
                ))}
                {/* Only shown once there's a carried-over balance to add to it —
                    otherwise this equals Total Payable and would just repeat it. */}
                {previousBalance > 0 && (
                  <div className="flex justify-between text-xs font-bold text-gray-700 border-t border-gray-200 pt-2">
                    <span>{t("currentLoan") || "This Bill"}</span>
                    <span dir="ltr">PKR {netSubtotal.toLocaleString()}</span>
                  </div>
                )}
                {previousBalance > 0 && (
                  <div className="flex justify-between text-xs text-amber-600 font-semibold">
                    <span>{t("previousBalance") || "Previous Balance"}</span>
                    <span dir="ltr">+ PKR {previousBalance.toLocaleString()}</span>
                  </div>
                )}
                <div className="border-t border-gray-200 pt-2 flex justify-between text-sm font-extrabold text-gray-900">
                  <span>{t("totalPayable")}</span>
                  <span className="text-emerald-700" dir="ltr">PKR {totalPayable.toLocaleString()}</span>
                </div>
                {borrowDeduction > 0 && (
                  <div className="flex justify-between text-xs text-purple-700 font-semibold">
                    <span>{t("paidFromBorrowed") || "Paid from Borrowed"}</span>
                    <span>- PKR {borrowDeduction.toLocaleString()}</span>
                  </div>
                )}
              </div>

              {/* How the bill is settled: cash / online / loan */}
              <PaymentTenders
                cashAmount={cashAmount}
                setCashAmount={setCashAmount}
                onlineAmount={onlineAmount}
                setOnlineAmount={setOnlineAmount}
                dueNow={dueNow}
                remaining={remaining}
                change={change}
                compact
              />


              {/* Checkout */}
              <button
                onClick={handleCheckout}
                disabled={cart.length === 0 || saving}
                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed text-white rounded-2xl font-extrabold text-sm transition-all shadow-md shadow-emerald-200 hover:shadow-lg hover:shadow-emerald-300 active:scale-[0.98] flex items-center justify-center gap-2.5"
              >
                <CheckCircle size={18} />
                {saving ? t("processing") || "Processing…" : `${t("processPayment") || "Process Payment"} · PKR ${totalPayable.toLocaleString()}`}
              </button>
            </div>
          </div>

          {/* ── Floating Cart Button (mobile only) ──────────────── */}
          <div className="lg:hidden">
            <button
              onClick={() => setShowMobileCart(true)}
              className="fixed bottom-5 end-5 z-40 w-16 h-16 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-2xl shadow-xl shadow-emerald-300 flex items-center justify-center transition-all"
            >
              <ShoppingCart size={24} />
              {itemCount > 0 && (
                <span className="absolute -top-2 -end-2 bg-red-500 text-white text-xs font-extrabold w-6 h-6 rounded-full flex items-center justify-center shadow-md border-2 border-white">
                  {itemCount > 99 ? "99+" : itemCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {editProductId && products.some((p) => p.id === editProductId) && (
          <ProductModal
            open
            editingProduct={products.find((p) => p.id === editProductId)}
            saving={savingProduct}
            onClose={() => !savingProduct && setEditProductId(null)}
            onSave={async (data) => {
              setSavingProduct(true);
              try {
                const { purchasesRemovedIds = [], ...fields } = data;
                const live = products.find((p) => p.id === editProductId);
                fields.purchases = mergePurchases(live?.purchases, fields.purchases, purchasesRemovedIds);
                fields.company = fields.companyName;
                fields.contact = fields.contactNumber;
                await updateDoc(doc(db, "products", editProductId), { ...fields, updatedAt: serverTimestamp() });
                showSuccess?.(t("productUpdated"));
                setEditProductId(null);
              } catch (err) {
                showError?.(err instanceof Error ? err.message : "Could not update the product.");
              } finally {
                setSavingProduct(false);
              }
            }}
          />
        )}

        {/* ── Add-to-Cart Popup ────────────────────────────────── */}
        {popupProduct && (
          <AddToCartPopup
            key={popupProduct.id}
            product={popupProduct}
            onClose={() => {
              setPopupProduct(null);
              // Close the loop: clear the query and hand focus back to the
              // search box so the next item is just "type, Enter" again.
              setQuery("");
              searchRef.current?.focus();
            }}
            onAdd={addToCart}
            onSaveRate={(productId, rate, category) => {
              // Fire-and-forget: the sale must not be blocked by a price write.
              // If it fails the line is still billed correctly — the cashier is
              // just asked for the rate again next time.
              setProductUnitPrice?.(productId, rate, category)?.catch?.(() => {});
            }}
          />
        )}

        {/* ── Missing-product flow: same form Admin uses, opened right over
            the sale in progress so the cart is never lost to a page change.
            Saving lands straight in the Add-to-Cart popup above. ────── */}
        {/* Cost history for a product on the list — read it, or record a rate
            that was never entered, without leaving the sale. */}
        <PurchaseCostSheet
          product={purchaseProduct}
          onClose={() => setPurchaseProductId(null)}
          onAdd={async ({ rate, date, unit }) => {
            await addProductPurchase(purchaseProductId, { rate, date, unit });
            showSuccess?.("Purchase rate saved");
          }}
          onEdit={async (entryId, patch) => {
            await editProductPurchase(purchaseProductId, entryId, patch);
            showSuccess?.("Purchase rate updated");
          }}
          onRemove={async (entryId) => {
            await deleteProductPurchase(purchaseProductId, entryId);
            showSuccess?.("Purchase rate removed");
          }}
        />

        <ProductModal
          open={showAddProduct}
          editingProduct={null}
          initialName={newProductName}
          saving={savingProduct}
          onClose={() => setShowAddProduct(false)}
          onSave={handleCreateProduct}
        />

        {/* ── Mobile Cart Drawer ───────────────────────────────── */}
        {showMobileCart && (
          <MobileCartDrawer
            cart={cart}
            updateQty={updateQty}
            removeItem={removeItem}
            clearCart={() => { clearCart(); setRemainingItems([]); }}
            subtotal={subtotal}
            netSubtotal={netSubtotal}
            totalPayable={totalPayable}
            previousBalance={previousBalance}
            cashAmount={cashAmount}
            setCashAmount={setCashAmount}
            onlineAmount={onlineAmount}
            setOnlineAmount={setOnlineAmount}
            dueNow={dueNow}
            paid={paid}
            remaining={remaining}
            change={change}
            discountInput={discountInput}
            setDiscountInput={setDiscountInput}
            discountVal={discountVal}
            expenses={expenses}
            setExpenses={setExpenses}
            remainingItems={remainingItems}
            setRemainingItems={setRemainingItems}
            expenseItems={expenseItems}
            expenseVal={expenseVal}
            borrowedBalance={borrowedBalance}
            useBorrowed={useBorrowed}
            setUseBorrowed={setUseBorrowed}
            borrowDeduction={borrowDeduction}
            handleCheckout={handleCheckout}
            saving={saving}
            error={error}
            onClose={() => setShowMobileCart(false)}
          />
        )}
        

        {/* ── Overpayment Popup ────────────────────────────────── */}
        {paymentSuccess && pendingChange && (
          <ChangeCreditPopup
            info={pendingChange}
            newCustomerName={changeNewCustomerName}
            setNewCustomerName={setChangeNewCustomerName}
            saving={changeSaving}
            error={changeError}
            onGiveCash={handleGiveChangeAsCash}
            onSaveCredit={handleSaveChangeAsCredit}
          />
        )}

        {/* ── Payment Success Modal ────────────────────────────── */}
        {paymentSuccess && completedReceipt && !showReceiptModal && !pendingChange && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="glass-card rounded-t-3xl sm:rounded-3xl w-full sm:max-w-sm p-6 sm:p-8 text-center">
              <div className="w-16 h-16 bg-emerald-100 rounded-3xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-emerald-100">
                <CheckCircle size={34} className="text-emerald-600" />
              </div>
              <h2 className="text-2xl font-extrabold text-gray-900 mb-1">Payment Done!</h2>
              <p className="text-gray-400 text-sm mb-5">
                {completedReceipt.billNumber != null ? `${t("billNo") || "Bill No"} #${completedReceipt.billNumber}` : `Receipt #${completedReceipt.id}`}
              </p>

              <div className="bg-gray-50 rounded-2xl p-4 mb-5 space-y-2.5 text-sm text-left">
                <div className="flex justify-between">
                  <span className="text-gray-500">Total</span>
                  <span className="font-extrabold text-gray-900">PKR {completedReceipt.total.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Paid</span>
                  <span>PKR {completedReceipt.paid.toLocaleString()}</span>
                </div>
                {completedReceipt.change > 0 && (
                  <div className={`flex justify-between ${changeOutcome === "credit" ? "text-purple-700" : "text-emerald-700"}`}>
                    <span>{changeOutcome === "credit" ? "Saved as Customer Credit" : "Change Returned"}</span>
                    <span className="font-bold">PKR {completedReceipt.change.toLocaleString()}</span>
                  </div>
                )}
                {completedReceipt.remaining > 0 && (
                  <div className="flex justify-between text-red-600 font-bold">
                    <span>Still Owed</span>
                    <span>PKR {completedReceipt.remaining.toLocaleString()}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  onClick={handleGenerateBill}
                  disabled={generatingBill}
                  className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white rounded-2xl font-bold transition-colors flex items-center justify-center gap-2 shadow-sm shadow-emerald-200"
                >
                  <Receipt size={18} />
                  {generatingBill ? "Generating…" : "Generate Bill"}
                </button>
                {/* Mistakes surface here, right after the sale — this is the
                    moment a cashier notices a wrong quantity, not two screens
                    later in the Receipts list. */}
                <button
                  onClick={() => setEditingBill(true)}
                  className="w-full py-3.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-2xl font-bold transition-colors flex items-center justify-center gap-2"
                >
                  <Pencil size={18} />
                  Edit Bill
                </button>
                <button
                  onClick={handleNewBill}
                  className="w-full py-3.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-2xl font-bold transition-colors flex items-center justify-center gap-2"
                >
                  <FileText size={18} />
                  New Sale
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Receipt Modal ────────────────────────────────────── */}
        {showReceiptModal && completedReceipt && (
          <ReceiptModal
            receipt={completedReceipt}
            storeInfo={storeInfo}
            printerSettings={printerSettings}
            onClose={() => {
              setShowReceiptModal(false);
              setPaymentSuccess(false);
              setCompletedReceipt(null);
            }}
            onEdit={() => setEditingBill(true)}
            t={t}
            isRTL={isRTL}
          />
        )}

        {/* ── Edit Bill ────────────────────────────────────────── */}
        {editingBill && completedReceipt && (
          <EditBillModal
            receipt={completedReceipt}
            onClose={() => setEditingBill(false)}
            onSaved={(updated) =>
              // Re-wrap through buildReceiptRecord so the print view keeps the
              // same derived shape it had before the edit.
              setCompletedReceipt(
                buildReceiptRecord(updated, {
                  generatedAt: completedReceipt.generatedAt || new Date().toISOString()
                })
              )
            }
          />
        )}
      </div>
    </>
  );
}

export { POSBilling };
