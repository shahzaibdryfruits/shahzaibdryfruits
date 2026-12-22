// Pending goods are notes, never sale lines: no stock or payable movement.
export function normalizeRemainingItems(rows = []) {
  if (!Array.isArray(rows) || rows.length > 50) throw new Error("Use at most 50 remaining items.");
  return rows.flatMap((row) => {
    const name = String(row.name || "").trim();
    const blankPrice = row.price == null || String(row.price).trim() === "";
    if (!name && blankPrice && (!row.qty || Number(row.qty) === 1)) return [];
    const qty = Number(row.qty);
    const price = blankPrice ? null : Number(row.price);
    if (!name) throw new Error("Enter a name for each remaining item.");
    if (!Number.isFinite(qty) || qty <= 0) throw new Error("Remaining-item quantity must be greater than zero.");
    if (price !== null && (!Number.isFinite(price) || price < 0)) throw new Error("Remaining-item prices must be blank or non-negative.");
    return [{ name, qty, unit: String(row.unit || "").trim(), price }];
  });
}
