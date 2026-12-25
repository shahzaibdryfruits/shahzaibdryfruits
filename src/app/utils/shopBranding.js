import { SHOP_CONFIG } from "../../shop.config.js";

export const DEFAULT_SHOP_NAME = SHOP_CONFIG.storeInfo.name;

export const SHOP_THEMES = [
  { id: "yellow", color: "#efbd16" },
  { id: "blue", color: "#005fb8" },
  { id: "green", color: "#166534" },
  { id: "purple", color: "#7e22ce" }
];

export function shopTheme(value) {
  return SHOP_THEMES.some(theme => theme.id === value) ? value : "yellow";
}

export function applyShopTheme(document, value) {
  const theme = SHOP_THEMES.find(theme => theme.id === shopTheme(value));
  document.documentElement.dataset.brandTheme = theme.id;
  const browserColor = document.querySelector('meta[name="theme-color"]');
  if (browserColor) browserColor.content = theme.color;
}

export function shopName(value) {
  return typeof value === "string" && value.trim() ? value.trim() : DEFAULT_SHOP_NAME;
}

// Only public branding is cached for the sign-in screen. Shop records remain
// behind staff authentication; a fresh browser starts with this shop's default.
export function loadShopBranding(storage, projectId) {
  try {
    const value = JSON.parse(storage.getItem(`shop_branding:v2:${projectId}`) || "null");
    return { name: shopName(value?.name), themeColor: shopTheme(value?.themeColor) };
  } catch { return { name: DEFAULT_SHOP_NAME, themeColor: "yellow" }; }
}

export function cacheShopBranding(storage, projectId, info) {
  try { storage.setItem(`shop_branding:v2:${projectId}`, JSON.stringify({ name: shopName(info.name), themeColor: shopTheme(info.themeColor) })); }
  catch { /* Branding still works when browser storage is unavailable. */ }
}
