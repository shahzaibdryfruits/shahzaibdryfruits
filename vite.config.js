import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

const __dirname = dirname(fileURLToPath(import.meta.url));

function figmaAssetResolver() {
  return {
    name: "figma-asset-resolver",
    resolveId(id) {
      if (id.startsWith("figma:asset/")) {
        const filename = id.replace("figma:asset/", "");
        return resolve(__dirname, "src/assets", filename);
      }
      return null;
    },
  };
}

export default defineConfig({
  plugins: [
    figmaAssetResolver(),
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt" rather than "autoUpdate": a POS must never swap its own code
      // out from under a cashier mid-transaction. PWAUpdatePrompt shows a
      // dismissible toast and reloads only when the user chooses to.
      registerType: "prompt",
      // Registration is handled by useRegisterSW() in PWAUpdatePrompt, so the
      // plugin should not also inject its own registration script.
      injectRegister: null,
      includeAssets: ["favicon-64.png", "apple-touch-icon.png", "icon.svg"],
      manifest: {
        name: "Basheer Gull Dry Fruits POS",
        short_name: "Basheer Gull",
        description: "Billing, inventory and customer loans for the shop counter.",
        lang: "en",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "any",
        background_color: "#ffffff",
        theme_color: "#efbd16",
        icons: [
          { src: "/pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/pwa-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Precache the app shell so the POS boots with no network at all.
        globPatterns: ["**/*.{js,css,html,png,svg,woff2,ttf}"],
        // The main bundle is ~1.9 MB and grows; the default 2 MiB cap would
        // silently drop it from the precache and break offline boot.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: "/index.html",
        // Firestore talks over long-lived streaming connections and keeps its
        // own IndexedDB cache — the service worker must never intercept it.
        navigateFallbackDenylist: [/^\/__/, /firestore\.googleapis\.com/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
            handler: "StaleWhileRevalidate",
            options: { cacheName: "google-fonts-css" },
          },
          {
            // External web fonts ship from here — without it cached, Urdu
            // falls back to a face that renders the script badly offline.
            urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-files",
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
  assetsInclude: ["**/*.svg", "**/*.csv"],
});
