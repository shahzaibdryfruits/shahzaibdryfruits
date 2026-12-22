import { RouterProvider } from "react-router";
import { router } from "./routes.js";
import { AuthProvider } from "./context/AuthContext.jsx";
import { AppProvider } from "./context/AppContext.jsx";
import { PWAUpdatePrompt } from "./components/common/PWAUpdatePrompt.jsx";

function App() {
  return (
    <AuthProvider>
      <AppProvider>
        <RouterProvider router={router} />
        {/* Inside AppProvider so it can use t(); renders nothing until the
            service worker reports a new version or first-time offline readiness. */}
        <PWAUpdatePrompt />
      </AppProvider>
    </AuthProvider>
  );
}

export { App as default };
