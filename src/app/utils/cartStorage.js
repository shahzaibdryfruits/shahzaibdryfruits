const CART_STORAGE_KEY = "pos_billing_cart";

function serializeCart(cart) {
  return cart.map((item) => ({
    productId: item.product.id,
    quantity: item.quantity,
    category: item.category,
    kind: item.kind === "cotton" ? "cotton" : "piece",
    ...(item.manualUnitPrice != null
      ? { manualUnitPrice: item.manualUnitPrice, measureLabel: item.measureLabel }
      : {})
  }));
}
function stockForKind(product, kind) {
  return Number((kind === "cotton" ? product.cottonStock : product.stock) || 0);
}

export function loadCartFromStorage(products) {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];

    const saved = JSON.parse(raw);
    if (!Array.isArray(saved)) return [];

    return saved
      .map((item) => {
        const product = products.find((p) => p.id === item.productId);
        if (!product || !item.quantity) return null;
        const category = ["standard", "premium", "gold", "other"].includes(item.category) ? item.category : "standard";
        const kind = item.kind === "cotton" ? "cotton" : "piece";
        const maxQty = Math.min(item.quantity, stockForKind(product, kind));
        // Weighed/manual lines can be fractional (e.g. 0.1 kg); only drop the
        // line once it's actually out of stock.
        if (maxQty <= 0) return null;
        if (item.manualUnitPrice != null) {
          return {
            product, quantity: maxQty, category, kind,
            manualUnitPrice: item.manualUnitPrice,
            measureLabel: item.measureLabel,
            lineId: `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
          };
        }
        return { product, quantity: maxQty, category, kind };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function saveCartToStorage(cart) {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(serializeCart(cart)));
}

export function clearCartStorage() {
  localStorage.removeItem(CART_STORAGE_KEY);
}
