import { ProtectedRoute } from "./ProtectedRoute.jsx";

function EmployeeRoute() {
  return <ProtectedRoute allowedRoles={["employee"]} />;
}

export { EmployeeRoute };
