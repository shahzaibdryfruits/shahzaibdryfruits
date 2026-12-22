import i18n from 'i18next';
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
import enReceipt from '../locales/en/reciepts.json';
import enReturns from '../locales/en/returns.json';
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
import urReceipt from '../locales/ur/reciepts.json';
import urReturns from '../locales/ur/returns.json';

import enFinance from '../locales/en/finance.json';
import urFinance from '../locales/ur/finance.json';

const resources = {
  en: {
    finance: enFinance, common: enCommon, auth: enAuth, nav: enNav, dashboard: enDashboard, products: enProducts,
    cart: enCart, customers: enCustomers, loans: enLoans, employees: enEmployees, settings: enSettings,
    receipt: enReceipt, returns: enReturns,
  },
  ur: {
    finance: urFinance, common: urCommon, auth: urAuth, nav: urNav, dashboard: urDashboard, products: urProducts,
    cart: urCart, customers: urCustomers, loans: urLoans, employees: urEmployees, settings: urSettings,
    receipt: urReceipt, returns: urReturns,
  }
};

const defaultLanguage = localStorage.getItem('app_language') || 'en';

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: defaultLanguage,
    fallbackLng: 'en',
    ns: ['receipt', 'common', 'auth', 'nav', 'dashboard', 'products', 'cart', 'customers', 'loans', 'employees', 'settings', 'returns', 'finance'],
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    react: { useSuspense: false }
  });

export default i18n;