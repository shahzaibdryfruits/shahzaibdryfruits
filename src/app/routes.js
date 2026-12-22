import { createBrowserRouter, redirect } from "react-router";
import { Login } from "./components/Login";
import { AdminRoute } from "./routes/AdminRoute.jsx";
import { EmployeeRoute } from "./routes/EmployeeRoute.jsx";
import { AdminLayout } from "./components/admin/AdminLayout";
import { AdminDashboard } from "./components/admin/AdminDashboard";
import { Products } from "./components/admin/Products";
import { StockWealth } from "./components/admin/StockWealth.jsx";
import { Inventory } from "./components/admin/Inventory";
import { Loans } from "./components/admin/Loans";
import { StoreExpenses } from "./components/admin/StoreExpenses";
import { Reports } from "./components/admin/Reports";
import { RecycleBin } from "./components/admin/RecycleBin";
import { Employees } from "./components/admin/Employees";
import { Settings } from "./components/admin/Settings";
import { EmployeeLayout } from "./components/employee/EmployeeLayout";
import { EmployeeDashboard } from "./components/employee/EmployeeDashboard";
import { POSBilling } from "./components/employee/POSBilling";
import { CustomerList } from "./components/employee/CustomerList";
import { Receipts } from "./components/employee/Receipts";
import { BorrowedLoans } from "./components/admin/BorrowedLoans";
import InventoryManagement from "./components/employee/InventoryManagement";
import { ReturnsManager } from "./components/shared/ReturnsManager";
const router = createBrowserRouter([
  {
    path: "/",
    loader: () => redirect("/login")
  },
  {
    path: "/login",
    Component: Login
  },
  {
    path: "/admin",
    Component: AdminRoute,
    children: [
      {
        Component: AdminLayout,
        children: [
          { index: true, loader: () => redirect("/admin/dashboard") },
          { path: "dashboard", Component: AdminDashboard },
          { path: "pos", Component: POSBilling },
          { path: "products", Component: Products },
          { path: "inventory", Component: Inventory },
          { path: "stock-wealth", Component: StockWealth },
          { path: "customers", Component: CustomerList },
          { path: "loans", Component: Loans },
          { path: "borrowedLoans", Component: BorrowedLoans },
          { path: "expenses", Component: StoreExpenses },
          { path: "receipts", Component: Receipts },
          { path: "returns", Component: ReturnsManager },
          { path: "reports", Component: Reports },
          { path: "employees", Component: Employees },
          { path: "recyclebin", Component: RecycleBin },
          { path: "settings", Component: Settings }
        ]
      }
    ]
  },
  {
    path: "/employee",
    Component: EmployeeRoute,
    children: [
      {
        Component: EmployeeLayout,
        children: [
          { index: true, loader: () => redirect("/employee/pos") },
          { path: "dashboard", Component: EmployeeDashboard },
          { path: "pos", Component: POSBilling },
          { path: "products", Component: Products },
          { path: "customers", Component: CustomerList },
          { path: "receipts", Component: Receipts },
          { path: "returns", Component: ReturnsManager },
          { path: "inventory", Component: InventoryManagement }
        ]
      }
    ]
  },
  {
    path: "*",
    loader: () => redirect("/login")
  }
]);

export { router };
