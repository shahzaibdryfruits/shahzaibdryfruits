export const PRODUCT_PRICE_FIELDS = [
  "standardPrice", "premiumPrice", "goldPrice",
  "standardCottonPrice", "premiumCottonPrice", "goldCottonPrice"
];

export function validateProductPrices(values) {
  return Object.fromEntries(PRODUCT_PRICE_FIELDS.map((field) => {
    const raw = values[field];
    const amount = Number(raw);
    if (raw == null || String(raw).trim() === "" || !Number.isFinite(amount) || amount < 0) {
      throw new Error("Enter a valid price of zero or more for every tier.");
    }
    return [field, amount];
  }));
}
