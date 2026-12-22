import { ProtectedRoute } from "./ProtectedRoute.jsx";

function AdminRoute() {
  return <ProtectedRoute allowedRoles={["admin"]} />;
}

export { AdminRoute };
