/**
 * Per-unit price formatter.
 * Renders a product's price normalized to a sensible unit (kg, L, 100g, 100ml)
 * so the buyer can compare 500g @ ₹60 against 1kg @ ₹110 at a glance.
 *
 * ponytail: explicit unit table; never fake precision. If the input lacks
 * a parseable weight/volume, returns null and the consumer shows nothing.
 */

export type BaseUnit = 'kg' | 'L' | 'piece';

const WEIGHT_RE = /(\d+(?:\.\d+)?)\s*(g|kg|ml|l)\b/i;

export interface UnitPrice {
  /** Display string, e.g. "₹120/kg". */
  label: string;
  /** Normalized price per base unit, paisa. */
  perBasePaisa: number;
  baseUnit: BaseUnit;
}

export function perUnitPrice(unitPaisa: number, weightOrVolume: string | null | undefined, itemCount = 1): UnitPrice | null {
  if (unitPaisa <= 0 || itemCount <= 0) return null;
  if (!weightOrVolume) return null;
  const m = weightOrVolume.match(WEIGHT_RE);
  if (!m || !m[1] || !m[2]) return null;
  const amount = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (amount <= 0) return null;

  let baseUnit: BaseUnit;
  let totalBaseUnits: number;
  if (unit === 'kg') {
    baseUnit = 'kg';
    totalBaseUnits = amount;
  } else if (unit === 'g') {
    baseUnit = 'kg';
    totalBaseUnits = amount / 1000;
  } else if (unit === 'l') {
    baseUnit = 'L';
    totalBaseUnits = amount;
  } else if (unit === 'ml') {
    baseUnit = 'L';
    totalBaseUnits = amount / 1000;
  } else {
    return null;
  }

  const perBasePaisa = Math.round((unitPaisa * itemCount) / totalBaseUnits);
  const rupees = perBasePaisa / 100;
  const isWhole = rupees === Math.floor(rupees);
  const label = rupees >= 100
    ? `₹${Math.round(rupees)}/${baseUnit}`
    : isWhole
      ? `₹${Math.round(rupees)}/${baseUnit}`
      : `₹${rupees.toFixed(2)}/${baseUnit}`;
  return { label, perBasePaisa, baseUnit };
}
