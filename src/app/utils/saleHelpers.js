// Shared pricing/stock/measure helpers for anywhere a product is sold — the
// POS checkout cart and the bill editor both need the exact same rules for
// "what can this product be sold as, and for how much."

export function getPrice(p, cat, kind = "piece") {
  const cotton = kind === "cotton";
  if (cat === "premium") return cotton ? (p.premiumCottonPrice || 0) : (p.premiumPrice || 0);
  if (cat === "gold") return cotton ? (p.goldCottonPrice || 0) : (p.goldPrice || 0);
  return cotton ? (p.standardCottonPrice || 0) : (p.standardPrice || 0);
}

export function kindStock(p, kind) {
  return Number((kind === "cotton" ? p.cottonStock : p.stock) || 0);
}

// Which sale kinds a product can be sold as (has stock for).
// The main unit (piece — e.g. Kg) is listed first, then cotton (bulk, e.g.
// تھیلہ). The popup pre-selects whichever kind comes first here, so this order
// sets the default too. Falls back to cotton when there's no piece stock.
export function availableKinds(p) {
  const kinds = [];
  if (kindStock(p, "piece") > 0) kinds.push("piece");
  if (kindStock(p, "cotton") > 0) kinds.push("cotton");
  return kinds;
}

export const KIND_LABEL = { piece: "Piece", cotton: "Cotton" };

export const CAT_CONFIG = {
  standard: {
    label: "Standard",
    short: "STD",
    color: "text-sky-700",
    bg: "bg-sky-50 border-sky-200",
    pill: "bg-sky-100 text-sky-700",
    dot: "bg-sky-500",
    ring: "ring-sky-400",
    gradient: "from-sky-400 to-blue-500"
  },
  premium: {
    label: "Premium",
    short: "PRE",
    color: "text-violet-700",
    bg: "bg-violet-50 border-violet-200",
    pill: "bg-violet-100 text-violet-700",
    dot: "bg-violet-500",
    ring: "ring-violet-400",
    gradient: "from-violet-400 to-purple-600"
  },
  gold: {
    label: "Gold",
    short: "GLD",
    color: "text-amber-700",
    bg: "bg-amber-50 border-amber-200",
    pill: "bg-amber-100 text-amber-700",
    dot: "bg-amber-500",
    ring: "ring-amber-400",
    gradient: "from-amber-400 to-orange-500"
  }
};

// The product's unit is typed by hand, so it reaches us in whatever spelling
// and case the shopkeeper used ("Kg", "kg", "KG", "kilo", "کلو"). Everything
// below keys off the measure KIND rather than the literal string — matching
// exactly would silently drop a product out of weigh-by-price the first time
// someone typed a lowercase "kg".
const MEASURE_ALIASES = {
  kg: ["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms", "kilogramme", "کلو", "کلوگرام"],
  g: ["g", "gm", "gms", "gram", "grams", "گرام"],
  l: ["l", "ltr", "ltrs", "liter", "liters", "litre", "litres", "لیٹر"],
  ml: ["ml", "milliliter", "milliliters", "millilitre", "millilitres", "ملیلیٹر"]
};

// Canonical measure kind for a typed unit, or null when it's a countable
// package (Bag, Bottle, Piece, or anything else the shopkeeper invents).
export function measureKind(unit) {
  const key = String(unit || "").trim().toLowerCase().replace(/[\s._-]/g, "");
  if (!key) return null;
  for (const kind of Object.keys(MEASURE_ALIASES)) {
    if (MEASURE_ALIASES[kind].includes(key)) return kind;
  }
  return null;
}

// Measure (weight/volume) units can be sold by a custom amount with a manual
// price. `options` = [entryUnitLabel, factorToStockUnit]. Stock is kept in the
// product's own unit (a "Kg" product's stock is in kg), so entering grams
// multiplies by 0.001 to deduct the right amount of kg.
export function measureInfo(unit) {
  switch (measureKind(unit)) {
    case "kg": return { base: "Kg", options: [["Kg", 1], ["g", 0.001]] };
    case "g": return { base: "g", options: [["g", 1], ["Kg", 1000]] };
    case "l": return { base: "L", options: [["L", 1], ["ml", 0.001]] };
    case "ml": return { base: "ml", options: [["ml", 1], ["L", 1000]] };
    default: return null;
  }
}

// Human-friendly label for a weighed amount (in the product's stock unit), e.g.
// 0.1 kg → "100 g", 0.25 L → "250 ml". Used when selling by rupee value.
export function friendlyMeasure(amountInStock, unit) {
  const a = Number(amountInStock) || 0;
  switch (measureKind(unit)) {
    case "kg": return a < 1 ? `${Math.round(a * 1000)} g` : `${+a.toFixed(3)} Kg`;
    case "l": return a < 1 ? `${Math.round(a * 1000)} ml` : `${+a.toFixed(3)} L`;
    case "g": return `${+a.toFixed(0)} g`;
    case "ml": return `${+a.toFixed(0)} ml`;
    default: return `${+a.toFixed(3)} ${unit}`;
  }
}

// Money rounded for display — avoids 0.30000000000000004 showing up in the
// price box when a weight multiplies out to a repeating fraction.
export function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

// Quantity display — weighed lines store amountInStock as a raw float (e.g.
// PKR 234 / a PKR 2850/Kg rate = 0.08210526315789474 Kg), which must never hit
// the screen as-is. Rounded to gram-level precision (3dp).
export function formatQty(qty) {
  const n = Number(qty) || 0;
  return +n.toFixed(3);
}
