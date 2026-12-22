import { useEffect, useRef, useState } from "react";
import { clearCartStorage, loadCartFromStorage, saveCartToStorage } from "../utils/cartStorage.js";

function usePersistedCart(products, dataReady = true) {
  const [cart, setCart] = useState([]);
  const restoredRef = useRef(false);

  useEffect(() => {
    if (restoredRef.current || !dataReady) return;

    setCart(loadCartFromStorage(products));
    restoredRef.current = true;
  }, [products, dataReady]);

  useEffect(() => {
    if (!restoredRef.current || !dataReady) return;

    setCart((prev) =>
      prev
        .map((item) => {
          const product = products.find((p) => p.id === item.product.id);
          if (!product) return null;
          const kind = item.kind === "cotton" ? "cotton" : "piece";
          const stockForKind = Number((kind === "cotton" ? product.cottonStock : product.stock)) || 0;
          const maxQty = Math.min(item.quantity, Math.max(0, stockForKind));
          // Weighed/manual lines can be fractional (e.g. 0.1 kg); only drop the
          // line once it's actually out of stock, matching loadCartFromStorage.
          if (maxQty <= 0) return null;
          return { ...item, product, quantity: maxQty };
        })
        .filter(Boolean)
    );
  }, [products, dataReady]);

  useEffect(() => {
    if (!restoredRef.current) return;
    if (cart.length === 0) {
      clearCartStorage();
      return;
    }
    saveCartToStorage(cart);
  }, [cart]);

  const clearCart = () => {
    setCart([]);
    clearCartStorage();
  };

  return [cart, setCart, clearCart];
}

export { usePersistedCart };
