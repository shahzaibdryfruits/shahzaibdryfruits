import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { useApp } from "../../context/AppContext.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Warehouse,
  CreditCard,
  BarChart2,
  Users,
  Contact,
  Settings,
  LogOut,
  Menu,
  ShoppingBasket,
  Wallet,
  Wifi,
  WifiOff,
  Bell,
  X,
  ArrowDownLeft,
  Undo2,
  Receipt,
  Trash2
} from "lucide-react";

import { LoanRemindersBell } from "../common/LoanReminders.jsx";
import { LanguageDropdown } from "../common/LanguageDropdown.jsx";

const navItems = [
  { key: "dashboard", path: "/admin/dashboard", icon: LayoutDashboard },
  { key: "posBilling", path: "/admin/pos", icon: ShoppingCart },
  { key: "products", path: "/admin/products", icon: Package },
  { key: "inventory", path: "/admin/inventory", icon: Warehouse },
  { key: "stockWealth", path: "/admin/stock-wealth", icon: Wallet },
  { key: "customerList", path: "/admin/customers", icon: Contact },
  { key: "loans", path: "/admin/loans", icon: CreditCard },
  { key: "borrowedLoans", path: "/admin/borrowedloans", icon: ArrowDownLeft },
  { key: "storeExpenses", path: "/admin/expenses", icon: Wallet },
  { key: "receipts", path: "/admin/receipts", icon: Receipt },
  { key: "returns", path: "/admin/returns", icon: Undo2 },
  { key: "reports", path: "/admin/reports", icon: BarChart2 },
  { key: "employees", path: "/admin/employees", icon: Users },
  { key: "recycleBin", path: "/admin/recyclebin", icon: Trash2 },
  { key: "settings", path: "/admin/settings", icon: Settings }
];

function AdminLayout() {
  const { t, isOnline, pendingSync } = useApp();
  const { profile, logout } = useAuth();
  const navigate = useNavigate();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const sidebarButtonRef = useRef(null);
  const drawerRef = useRef(null);

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const focusFirstInDrawer = () => {
    const el = drawerRef.current?.querySelector(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    el?.focus?.();
  };

  useEffect(() => {
    if (!sidebarOpen) return;
    const id = window.setTimeout(() => focusFirstInDrawer(), 0);
    return () => window.clearTimeout(id);
  }, [sidebarOpen]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (!sidebarOpen) return;

      if (e.key === "Escape") {
        e.preventDefault();
        setSidebarOpen(false);
        sidebarButtonRef.current?.focus?.();
        return;
      }

      if (e.key !== "Tab") return;

      const focusables = drawerRef.current?.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );

      if (!focusables || focusables.length === 0) return;

      const list = Array.from(focusables);
      const first = list[0];
      const last = list[list.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-white/15 rounded-xl flex items-center justify-center">
            <ShoppingBasket size={20} className="text-white" />
          </div>
          <div>
            <p className="font-bold text-white text-base leading-tight">{t("appName")}</p>
            <p className="text-emerald-300 text-xs">Admin Panel</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            sidebarButtonRef.current?.focus?.();
          }}
          className="w-[44px] h-[44px] p-0 hover:bg-white/10 rounded-xl text-white/60 flex items-center justify-center"
        >
          <X size={18} />
        </button>
      </div>

      <div className="mx-4 border-t border-white/10 mb-3" />

      <nav className="flex-1 px-3 space-y-0.5 overflow-y-auto">
        {navItems.map(({ key, path, icon: Icon }) => (
          <NavLink
            key={key}
            to={path}
            onClick={() => {
              setSidebarOpen(false);
              sidebarButtonRef.current?.focus?.();
            }}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3.5 min-h-[44px] py-3 rounded-xl transition-all text-sm font-medium ${
                isActive
                  ? "bg-white text-emerald-800 shadow-sm"
                  : "text-emerald-100/80 hover:bg-white/10 hover:text-white"
              }`
            }
          >
            <Icon size={18} />
            <span>{t(key)}</span>
          </NavLink>
        ))}
      </nav>

      <div className="mx-4 border-t border-white/10 mt-3 mb-3" />

      <div className="px-3 pb-5 space-y-1">
        <div className="px-3.5 py-3 bg-white/10 rounded-xl">
          <p className="text-emerald-300 text-xs mb-0.5">Signed in as</p>
          <p className="text-white font-semibold text-sm truncate">{profile?.name}</p>
          <p className="text-emerald-400 text-xs truncate">{profile?.email}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            handleLogout();
            setSidebarOpen(false);
          }}
          className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-red-300 hover:bg-red-500/15 hover:text-red-200 transition-colors text-sm font-medium"
        >
          <LogOut size={17} />
          <span>{t("logout")}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh bg-gray-50 overflow-hidden">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex w-64 bg-gradient-to-b from-emerald-700 to-emerald-900 flex-col flex-shrink-0 shadow-xl">
        <SidebarContent />
      </aside>

      {/* Mobile sidebar drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-[fadeIn_160ms_ease-out_forwards]"
            onClick={() => {
              setSidebarOpen(false);
              sidebarButtonRef.current?.focus?.();
            }}
          />

          <div
            ref={drawerRef}
            className="relative w-64 bg-gradient-to-b from-emerald-700 to-emerald-900 flex flex-col shadow-2xl animate-[slideIn_180ms_ease-out_forwards]"
          >
            <SidebarContent />
          </div>

          <style>{`
            @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
            @keyframes slideIn { from { transform: translateX(-12px); opacity: 0.95 } to { transform: translateX(0); opacity: 1 } }
          `}</style>
        </div>
      )}

      {/* Main */}
      <div className="min-h-0 min-w-0 flex-1 flex flex-col overflow-hidden">
        <header className="bg-white border-b border-gray-100 px-4 lg:px-6 h-14 flex items-center justify-between flex-shrink-0 shadow-sm">
          <button
            ref={sidebarButtonRef}
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden w-[44px] h-[44px] p-0 rounded-xl hover:bg-gray-100 text-gray-600 flex items-center justify-center"
            aria-label="Open navigation"
            aria-controls="admin-nav-drawer"
          >
            <Menu size={20} />
          </button>

          <div className="hidden lg:block" />

          <div className="flex items-center gap-2">
            {pendingSync > 0 && (
              <span className="flex items-center gap-1.5 bg-amber-50 text-amber-600 border border-amber-200 px-3 py-1.5 rounded-xl text-xs font-semibold">
                <Bell size={13} />
                {pendingSync} {t("syncPending")}
              </span>
            )}

            <span
              className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                isOnline
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-red-50 text-red-600 border-red-200"
              }`}
            >
              {isOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
              {isOnline ? t("online") : t("offline")}
            </span>

            <LoanRemindersBell />
            <LanguageDropdown />
          </div>
        </header>

        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export { AdminLayout };

