// Shared unit/packaging formatting so the POS, the printed receipt and the loan
// history all describe a sold line the same way, e.g. "2 bags of 25kg",
// "1 piece of 2kg", "2 Cotton of 1 liter".

// Canonical content base units the form/print understand. `tight` = no space
// between the number and the unit ("25kg"); otherwise a space ("1 liter").
export const BASE_UNITS = [
  { value: "kg", label: "kg", tight: true },
  { value: "g", label: "g", tight: true },
  { value: "ml", label: "ml", tight: true },
  { value: "liter", label: "liter", tight: false },
  { value: "pcs", label: "pcs", tight: false }
];

// Package labels that take an English plural "s" for qty > 1. Measure/uncountable
// labels (Cotton, Kg, Liter…) and any non-English (Urdu) label are left as-is.
const PLURALIZE = new Set(["Bag", "Bottle", "Piece", "Carton", "Pack", "Box", "Dozen", "Packet"]);

export function pluralizeUnit(label, qty) {
  if (!label) return "";
  return Number(qty) > 1 && PLURALIZE.has(label) ? `${label}s` : label;
}

// Bare content size like "25kg" / "1 liter" (no quantity, no label).
export function sizeLabel(value, base) {
  const v = Number(value) || 0;
  if (v <= 0 || !base) return "";
  const cfg = BASE_UNITS.find((b) => b.value === base);
  return `${v}${cfg && cfg.tight ? "" : " "}${cfg ? cfg.label : base}`;
}

// Content suffix like " of 25kg" / " of 1 liter". Empty when there is no size.
export function contentSuffix(value, base) {
  const v = Number(value) || 0;
  if (v <= 0 || !base) return "";
  const cfg = BASE_UNITS.find((b) => b.value === base);
  const text = cfg ? cfg.label : base;
  const tight = cfg ? cfg.tight : false;
  return ` of ${v}${tight ? "" : " "}${text}`;
}

// Full descriptor for a sold line. `label` should already be resolved to the
// display language (so Urdu labels skip English pluralization automatically).
// `qty` `label` `value` `base` → "2 bags of 25kg".
export function formatUnitQty(qty, { label, value, base } = {}) {
  const n = Number(qty) || 0;
  const lbl = pluralizeUnit(label, n);
  return `${n}${lbl ? ` ${lbl}` : ""}${contentSuffix(value, base)}`;
}
