const fs = require('fs');
const path = require('path');

const srcDir = path.join(__dirname, 'src');

// 1. Full Folder Structure
const dirs = [
  'locales/en',
  'locales/ur',
  'i18n',
  'services',
  'hooks',
  'components'
];

dirs.forEach(dir => {
  fs.mkdirSync(path.join(srcDir, dir), { recursive: true });
});

// 2. Translation System (FULL JSON FILES)
const namespaces = [
  'common', 'auth', 'nav', 'dashboard', 'products', 
  'cart', 'customers', 'loans', 'employees', 'settings'
];

const enData = {
  common: {
    "appName": "Smart Grocery POS", "save": "Save", "cancel": "Cancel", "update": "Update", "delete": "Delete", "edit": "Edit", "confirm": "Confirm", "back": "Back", "clear": "Clear", "close": "Close", "search": "Search", "export": "Export", "print": "Print", "add": "Add", "view": "View", "saving": "Saving...", "deleting": "Deleting...", "loading": "Loading...", "processing": "Processing...", "active": "Active", "inactive": "Inactive", "status": "Status", "online": "Online", "offline": "Offline", "optional": "Optional", "success": "Success", "error": "Error"
  },
  auth: {
    "login": "Login", "username": "Username", "password": "Password", "rememberMe": "Remember Me", "adminLogin": "Admin Login", "employeeLogin": "Employee Login", "forgotPassword": "Forgot Password?", "resetPasswordSent": "If this email is registered, a reset link has been sent.", "signingIn": "Signing in...", "signedInAs": "Signed in as", "logout": "Logout"
  },
  nav: {
    "dashboard": "Dashboard", "products": "Products", "inventory": "Inventory", "loans": "Loans", "borrowedLoans": "Borrowed Loans", "reports": "Reports", "employees": "Employees", "settings": "Settings", "posBilling": "POS Billing", "customerHistory": "Customer History", "customerList": "Customer List", "receipts": "Receipts", "inventoryManagement": "Inventory Management", "adminPanel": "Admin Panel", "employeePanel": "Employee Panel"
  },
  dashboard: {
    "totalProducts": "Total Products", "dailyRevenue": "Daily Revenue", "monthlyRevenue": "Monthly Revenue", "yearlyRevenue": "Yearly Revenue", "totalLoan": "Total Loan Amount", "revenueOverview": "Revenue Overview", "productStatistics": "Product Statistics", "outstanding": "Outstanding Loans", "outOfStockItems": "Out of Stock Items", "lowStockAlert": "Low Stock Alert", "todaysSales": "Today's Sales", "billsGenerated": "Bills Generated", "pendingLoans": "Pending Loans", "availableProducts": "Available Products", "readyToStart": "Ready to start!", "noSalesData": "No sales data available yet.", "sixMonthView": "6-month view", "revenueSummary": "Revenue Summary"
  },
  products: {
    "addProduct": "Add Product", "editProduct": "Edit Product", "deleteProduct": "Delete Product", "searchProduct": "Search Products...", "productName": "Product Name", "standardPrice": "Standard Price", "premiumPrice": "Premium Price", "goldPrice": "Gold Price", "stockQuantity": "Stock Quantity", "category": "Category", "noProducts": "No products found", "totalProductsCount": "total products", "inStock": "In Stock", "lowStock": "Low Stock", "outOfStock": "Out of Stock", "cannotBeUndone": "This action cannot be undone.", "productAddedSuccess": "Product added successfully", "productNameRequired": "Product name is required.", "standard": "Standard", "premium": "Premium", "gold": "Gold", "priceCategory": "Price Category"
  },
  cart: {
    "addToCart": "Add to Cart", "cart": "Cart", "subtotal": "Subtotal", "total": "Total", "items": "Items", "quantity": "Qty", "price": "Price", "lineTotal": "Line Total", "unitsInStock": "units in stock", "emptyCart": "Your cart is empty", "addProductsToStart": "Add products to start billing", "processPayment": "Process Payment", "printReceipt": "Print Receipt", "generateBill": "Generate Bill", "downloadPdf": "Download PDF", "newBill": "New Bill", "checkout": "Checkout", "clearCart": "Clear Cart", "paymentMethod": "Payment Method", "cash": "Cash", "card": "Card", "digital": "Digital", "discount": "Discount", "tax": "Tax", "grandTotal": "Grand Total", "changeReturned": "Change Returned", "processSaleSuccess": "Sale processed successfully"
  },
  customers: {
    "customerName": "Customer Name", "customerPhone": "Customer Phone", "customerId": "Customer ID", "searchCustomerByName": "Search by customer name...", "matchingCustomers": "Matching customers — select by ID", "selectedCustomer": "Selected customer", "selectCustomerHint": "Select a customer from the list", "newCustomerHint": "Leave blank for walk-in, or enter details for a new customer.", "walkInOptional": "Optional for walk-in", "noCustomersYet": "No customers in the system yet", "addCustomer": "Add Customer", "editCustomer": "Edit Customer", "deleteCustomer": "Delete Customer", "customerRecords": "Customer Records", "noCustomerFound": "No customer found with this ID", "searchCustomer": "Search by Customer ID...", "customerAddedSuccess": "Customer added successfully", "location": "Location", "existingCustomer": "Existing Customer", "newCustomer": "New customer"
  },
  loans: {
    "paidAmount": "Paid Amount", "remainingAmount": "Remaining Amount", "previousBalance": "Previous Balance", "totalPayable": "Total Payable", "existingLoanWarning": "Warning: This customer has an existing loan of PKR", "dueDate": "Due Date", "paymentHistory": "Payment History", "totalBills": "Total Bills", "loanHistory": "Loan History", "totalPaid": "Total Paid", "viewHistory": "View History", "addLoan": "Add Loan", "editLoan": "Edit Loan", "loanAmount": "Loan Amount", "remainingBalance": "Remaining Balance", "loanAccounts": "Loan Accounts", "moneyOwedToStore": "Money customers owe to the store", "moneyStoreOwes": "Money the store owes to lenders", "noActiveLoans": "No active loan customers.", "lenderName": "Lender Name", "borrowedFrom": "Borrowed From", "repayment": "Repayment", "addRepayment": "Add Repayment", "interestRate": "Interest Rate (%)", "dateTaken": "Date Taken", "notes": "Notes", "makePayment": "Make Payment", "paidInFull": "Paid in full"
  },
  employees: {
    "name": "Name", "role": "Role", "email": "Email", "phone": "Phone", "addEmployee": "Add Employee", "editEmployee": "Edit Employee", "deleteEmployee": "Delete Employee", "employeeName": "Employee Name", "employeeId": "Employee ID", "employeePassword": "Employee Password", "updatePassword": "Update Password", "currentPassword": "Current Password", "newPassword": "New Password", "employeeAddedSuccess": "Employee added successfully", "employeeUpdatedSuccess": "Employee updated successfully"
  },
  settings: {
    "language": "Language", "english": "English", "urdu": "Urdu", "storeInfo": "Store Information", "printerSettings": "Printer Settings", "theme": "Theme", "storeName": "Store Name", "storeAddress": "Store Address", "storePhone": "Store Phone", "saveChanges": "Save Changes", "printSettings": "Print Settings", "paperSize": "Paper Size", "receiptFooter": "Receipt Footer", "receiptHeader": "Receipt Header", "rtlEnabled": "RTL layout is enabled for Urdu. The interface will display right-to-left.", "firebaseConnected": "Firebase connected. Data is syncing with Firestore.", "savedSuccess": "Settings Saved!"
  }
};

const urData = {
  common: {
    "appName": "سمارٹ گروسری پی او ایس", "save": "محفوظ", "cancel": "منسوخ", "update": "اپ ڈیٹ", "delete": "حذف", "edit": "ترمیم", "confirm": "تصدیق", "back": "واپس", "clear": "صاف", "close": "بند", "search": "تلاش", "export": "برآمد", "print": "پرنٹ", "add": "شامل کریں", "view": "دیکھیں", "saving": "محفوظ ہو رہا ہے...", "deleting": "حذف ہو رہا ہے...", "loading": "لوڈ ہو رہا ہے...", "processing": "عمل ہو رہا ہے...", "active": "فعال", "inactive": "غیر فعال", "status": "حیثیت", "online": "آن لائن", "offline": "آف لائن", "optional": "اختیاری", "success": "کامیابی", "error": "خرابی"
  },
  auth: {
    "login": "لاگ ان", "username": "صارف نام", "password": "پاس ورڈ", "rememberMe": "یاد رکھیں", "adminLogin": "ایڈمن لاگ ان", "employeeLogin": "ملازم لاگ ان", "forgotPassword": "پاس ورڈ بھول گئے؟", "resetPasswordSent": "اگر یہ ای میل رجسٹرڈ ہے تو ریسیٹ لنک بھیج دی گئی ہے۔", "signingIn": "لاگ ان ہو رہے ہیں...", "signedInAs": "لاگ ان ہیں", "logout": "لاگ آؤٹ"
  },
  nav: {
    "dashboard": "ڈیش بورڈ", "products": "مصنوعات", "inventory": "انوینٹری", "loans": "قرضے", "borrowedLoans": "لیے گئے قرضے", "reports": "رپورٹس", "employees": "ملازمین", "settings": "ترتیبات", "posBilling": "پی او ایس بلنگ", "customerHistory": "کسٹمر ہسٹری", "customerList": "کسٹمر فہرست", "receipts": "رسیدیں", "inventoryManagement": "انوینٹری مینجمنٹ", "adminPanel": "ایڈمن پینل", "employeePanel": "ملازم پینل"
  },
  dashboard: {
    "totalProducts": "کل مصنوعات", "dailyRevenue": "یومیہ آمدنی", "monthlyRevenue": "ماہانہ آمدنی", "yearlyRevenue": "سالانہ آمدنی", "totalLoan": "کل قرض رقم", "revenueOverview": "آمدنی کا جائزہ", "productStatistics": "مصنوعات اعداد", "outstanding": "بقایا قرضے", "outOfStockItems": "ختم شدہ اشیاء", "lowStockAlert": "کم اسٹاک انتباہ", "todaysSales": "آج کی فروخت", "billsGenerated": "بلز جنریٹ", "pendingLoans": "زیر التوا قرضے", "availableProducts": "دستیاب مصنوعات", "readyToStart": "شروع کرنے کی تیاری!", "noSalesData": "ابھی کوئی فروخت کا ڈیٹا نہیں ہے۔", "sixMonthView": "6 ماہ کا جائزہ", "revenueSummary": "آمدنی خلاصہ"
  },
  products: {
    "addProduct": "مصنوعہ شامل کریں", "editProduct": "مصنوعہ ترمیم", "deleteProduct": "مصنوعہ حذف", "searchProduct": "مصنوعہ تلاش کریں...", "productName": "مصنوعہ کا نام", "standardPrice": "معیاری قیمت", "premiumPrice": "پریمیم قیمت", "goldPrice": "گولڈ قیمت", "stockQuantity": "اسٹاک مقدار", "category": "زمرہ", "noProducts": "کوئی مصنوعہ نہیں ملا", "totalProductsCount": "کل مصنوعات", "inStock": "دستیاب", "lowStock": "کم اسٹاک", "outOfStock": "ختم شدہ", "cannotBeUndone": "یہ عمل واپس نہیں ہو سکتا۔", "productAddedSuccess": "مصنوعہ کامیابی سے شامل کیا گیا", "productNameRequired": "مصنوعہ کا نام ضروری ہے۔", "standard": "معیاری", "premium": "پریمیم", "gold": "گولڈ", "priceCategory": "قیمت زمرہ"
  },
  cart: {
    "addToCart": "کارٹ میں شامل", "cart": "کارٹ", "subtotal": "ذیلی کل", "total": "کل", "items": "اشیاء", "quantity": "مقدار", "price": "قیمت", "lineTotal": "سطری مجموعہ", "unitsInStock": "یونٹ اسٹاک میں", "emptyCart": "کارٹ خالی ہے", "addProductsToStart": "بلنگ شروع کرنے کے لیے مصنوعات شامل کریں", "processPayment": "ادائیگی کریں", "printReceipt": "رسید پرنٹ", "generateBill": "بل بنائیں", "downloadPdf": "پی ڈی ایف", "newBill": "نیا بل", "checkout": "چیک آؤٹ", "clearCart": "کارٹ صاف", "paymentMethod": "ادائیگی کا طریقہ", "cash": "نقد", "card": "کارڈ", "digital": "ڈیجیٹل", "discount": "چھوٹ", "tax": "ٹیکس", "grandTotal": "کل رقم", "changeReturned": "واپس کی گئی رقم", "processSaleSuccess": "فروخت کامیابی سے عمل میں آئی"
  },
  customers: {
    "customerName": "کسٹمر کا نام", "customerPhone": "کسٹمر فون", "customerId": "کسٹمر آئی ڈی", "searchCustomerByName": "نام سے کسٹمر تلاش کریں...", "matchingCustomers": "متعدد کسٹمر — ID سے منتخب کریں", "selectedCustomer": "منتخب شدہ کسٹمر", "selectCustomerHint": "فہرست سے کسٹمر منتخب کریں", "newCustomerHint": "واک ان کے لیے خالی رکھیں، یا نئے کسٹمر کی تفصیلات درج کریں۔", "walkInOptional": "واک ان کے لیے اختیاری", "noCustomersYet": "ابھی کوئی کسٹمر موجود نہیں", "addCustomer": "کسٹمر شامل کریں", "editCustomer": "کسٹمر ترمیم", "deleteCustomer": "کسٹمر حذف", "customerRecords": "کسٹمر ریکارڈ", "noCustomerFound": "اس آئی ڈی سے کوئی کسٹمر نہیں ملا", "searchCustomer": "کسٹمر آئی ڈی سے تلاش کریں...", "customerAddedSuccess": "کسٹمر کامیابی سے شامل ہویا", "location": "مقام", "existingCustomer": "موجودہ کسٹمر", "newCustomer": "نیا کسٹمر"
  },
  loans: {
    "paidAmount": "ادا شدہ رقم", "remainingAmount": "باقی رقم", "previousBalance": "پچھلا بیلنس", "totalPayable": "کل قابل ادائیگی", "existingLoanWarning": "انتباہ: اس کسٹمر کا پچھلا قرض ہے PKR", "dueDate": "ادائیگی کی تاریخ", "paymentHistory": "ادائیگی تاریخ", "totalBills": "کل بلز", "loanHistory": "قرض تاریخ", "totalPaid": "کل ادا شدہ", "viewHistory": "تاریخ دیکھیں", "addLoan": "قرض شامل", "editLoan": "قرض ترمیم", "loanAmount": "قرض کی رقم", "remainingBalance": "باقی رقم", "loanAccounts": "قرض کھاتے", "moneyOwedToStore": "کسٹمر دکان کی رقم", "moneyStoreOwes": "دکان قرض دہندہ ہے", "noActiveLoans": "کوئی فعال قرض کسٹمر نہیں۔", "lenderName": "قرض دہندہ کا نام", "borrowedFrom": "سے لیا", "repayment": "واپسی", "addRepayment": "واپسی شامل", "interestRate": "سود کی شرح (%)", "dateTaken": "لیے جانے کی تاریخ", "notes": "نوٹس", "makePayment": "ادائیگی کریں", "paidInFull": "مکمل ادا ہو گیا"
  },
  employees: {
    "name": "نام", "role": "کردار", "email": "ای میل", "phone": "فون", "addEmployee": "ملازم شامل", "editEmployee": "ملازم ترمیم", "deleteEmployee": "ملازم حذف", "employeeName": "ملازم کا نام", "employeeId": "ملازم آئی ڈی", "employeePassword": "ملازم پاس ورڈ", "updatePassword": "پاس ورڈ اپ ڈیٹ", "currentPassword": "موجودہ پاس ورڈ", "newPassword": "نیا پاس ورڈ", "employeeAddedSuccess": "ملازم کامیابی سے شامل ہویا", "employeeUpdatedSuccess": "ملازم کامیابی سے اپ ڈیٹ ہویا"
  },
  settings: {
    "language": "زبان", "english": "English", "urdu": "اردو", "storeInfo": "دکان کی معلومات", "printerSettings": "پرنٹر سیٹنگز", "theme": "تھیم", "storeName": "دکان کا نام", "storeAddress": "دکان کا پتہ", "storePhone": "دکان کا فون", "saveChanges": "تبدیلیاں محفوظ", "printSettings": "پرنٹ سیٹنگز", "paperSize": "کاغذ سائز", "receiptFooter": "رسید فوٹر", "receiptHeader": "رسید ہیڈر", "rtlEnabled": "اردو کے لیے RTL لے آؤٹ فعال ہے۔", "firebaseConnected": "Firebase منسلک ہے۔ ڈیٹا سنک ہو رہا ہے۔", "savedSuccess": "محفوظ!"
  }
};

namespaces.forEach(ns => {
  fs.writeFileSync(path.join(srcDir, `locales/en/${ns}.json`), JSON.stringify(enData[ns] || {}, null, 2));
  fs.writeFileSync(path.join(srcDir, `locales/ur/${ns}.json`), JSON.stringify(urData[ns] || {}, null, 2));
});

// 3. i18n Configuration File (FULL)
const i18nContent = `import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

// Import English Namespaces
import enCommon from '../locales/en/common.json';
import enAuth from '../locales/en/auth.json';
import enNav from '../locales/en/nav.json';
import enDashboard from '../locales/en/dashboard.json';
import enProducts from '../locales/en/products.json';
import enCart from '../locales/en/cart.json';
import enCustomers from '../locales/en/customers.json';
import enLoans from '../locales/en/loans.json';
import enEmployees from '../locales/en/employees.json';
import enSettings from '../locales/en/settings.json';

// Import Urdu Namespaces
import urCommon from '../locales/ur/common.json';
import urAuth from '../locales/ur/auth.json';
import urNav from '../locales/ur/nav.json';
import urDashboard from '../locales/ur/dashboard.json';
import urProducts from '../locales/ur/products.json';
import urCart from '../locales/ur/cart.json';
import urCustomers from '../locales/ur/customers.json';
import urLoans from '../locales/ur/loans.json';
import urEmployees from '../locales/ur/employees.json';
import urSettings from '../locales/ur/settings.json';

const resources = {
  en: {
    common: enCommon, auth: enAuth, nav: enNav, dashboard: enDashboard, products: enProducts, 
    cart: enCart, customers: enCustomers, loans: enLoans, employees: enEmployees, settings: enSettings,
  },
  ur: {
    common: urCommon, auth: urAuth, nav: urNav, dashboard: urDashboard, products: urProducts, 
    cart: urCart, customers: urCustomers, loans: urLoans, employees: urEmployees, settings: urSettings,
  }
};

const defaultLanguage = localStorage.getItem('app_language') || 'en';

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: defaultLanguage,
    fallbackLng: 'en',
    ns: ['common', 'auth', 'nav', 'dashboard', 'products', 'cart', 'customers', 'loans', 'employees', 'settings'],
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    react: { useSuspense: false }
  });

export default i18n;
`;
fs.writeFileSync(path.join(srcDir, 'i18n/i18n.js'), i18nContent);

// 4. Firebase Language Persistence
const languageServiceContent = `import { db } from '../firebase';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';

const STORAGE_KEY = 'app_language';

export const saveLanguagePreference = async (userId, langCode) => {
  localStorage.setItem(STORAGE_KEY, langCode);

  if (userId && db) {
    try {
      const userLangRef = doc(db, 'users', userId, 'preferences', 'language');
      await setDoc(userLangRef, {
        language: langCode,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (error) {
      console.error("Failed to save language to Firebase:", error);
    }
  }
};

export const getLanguagePreference = async (userId) => {
  const localLang = localStorage.getItem(STORAGE_KEY);

  if (userId && db) {
    try {
      const userLangRef = doc(db, 'users', userId, 'preferences', 'language');
      const docSnap = await getDoc(userLangRef);
      
      if (docSnap.exists() && docSnap.data().language) {
        const firestoreLang = docSnap.data().language;
        if (firestoreLang !== localLang) {
          localStorage.setItem(STORAGE_KEY, firestoreLang);
        }
        return firestoreLang;
      }
    } catch (error) {
      console.error("Failed to fetch language from Firebase:", error);
    }
  }

  return localLang || 'en';
};
`;
fs.writeFileSync(path.join(srcDir, 'services/languageService.js'), languageServiceContent);

// 5. React Hook
const useLanguageContent = `import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { saveLanguagePreference, getLanguagePreference } from '../services/languageService';

export const useLanguage = (userId = null) => {
  const { i18n } = useTranslation();
  const [currentLang, setCurrentLang] = useState(i18n.language || 'en');
  const [isLanguageLoaded, setIsLanguageLoaded] = useState(false);

  useEffect(() => {
    const initializeLanguage = async () => {
      try {
        const preferredLang = await getLanguagePreference(userId);
        
        if (i18n.language !== preferredLang) {
          await i18n.changeLanguage(preferredLang);
        }
        
        setCurrentLang(preferredLang);
        applyDocumentDirection(preferredLang);
      } catch (error) {
        console.error("Error initializing language:", error);
      } finally {
        setIsLanguageLoaded(true);
      }
    };

    initializeLanguage();
  }, [userId, i18n]);

  const applyDocumentDirection = (langCode) => {
    const htmlEl = document.documentElement;
    if (langCode === 'ur') {
      htmlEl.setAttribute('dir', 'rtl');
      htmlEl.setAttribute('lang', 'ur');
    } else {
      htmlEl.setAttribute('dir', 'ltr');
      htmlEl.setAttribute('lang', 'en');
    }
  };

  const changeLanguage = async (newLang) => {
    try {
      await i18n.changeLanguage(newLang);
      setCurrentLang(newLang);
      applyDocumentDirection(newLang);
      await saveLanguagePreference(userId, newLang);
    } catch (error) {
      console.error("Error changing language:", error);
    }
  };

  return {
    currentLang,
    changeLanguage,
    isLanguageLoaded,
    isRTL: currentLang === 'ur'
  };
};
`;
fs.writeFileSync(path.join(srcDir, 'hooks/useLanguage.js'), useLanguageContent);

// 6. React Example Usage
const exampleContent = `import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../hooks/useLanguage';
import { Globe } from 'lucide-react';

export function LanguageSettingsExample({ currentUserId }) {
  const { t } = useTranslation(['settings', 'common']);
  const { currentLang, changeLanguage, isLanguageLoaded, isRTL } = useLanguage(currentUserId);

  if (!isLanguageLoaded) return <div>{t('common:loading')}</div>;

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 max-w-md mx-auto mt-10">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center text-blue-600">
          <Globe size={20} />
        </div>
        <h2 className="text-xl font-bold text-gray-800">
          {t('settings:language')}
        </h2>
      </div>

      <div className="flex bg-gray-100 p-1 rounded-xl">
        <button
          onClick={() => changeLanguage('en')}
          className={\`flex-1 py-2.5 rounded-lg text-sm font-bold transition-all \${
            currentLang === 'en' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
          }\`}
        >
          {t('settings:english')}
        </button>
        <button
          onClick={() => changeLanguage('ur')}
          className={\`flex-1 py-2.5 rounded-lg text-sm font-bold transition-all \${
            currentLang === 'ur' ? 'bg-white text-green-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
          }\`}
        >
          {t('settings:urdu')}
        </button>
      </div>

      {isRTL && (
        <div className="mt-4 p-3 bg-green-50 text-green-700 rounded-xl text-sm border border-green-100">
          {t('settings:rtlEnabled')}
        </div>
      )}
      
      <div className="mt-8 pt-4 border-t border-gray-100 flex justify-end">
        <button className="px-5 py-2.5 bg-gray-900 text-white rounded-xl text-sm font-bold hover:bg-gray-800 transition">
          {t('common:save')}
        </button>
      </div>
    </div>
  );
}
`;
fs.writeFileSync(path.join(srcDir, 'components/LanguageSettingsExample.jsx'), exampleContent);

console.log("i18n system generated successfully in src directory.");
