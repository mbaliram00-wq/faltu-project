/**
 * S1.3 — CartQuantityStepper state (UI_UX_SYSTEM §Domain Components): the
 * catalog `+ Cart` button morphs into a −/qty/+ stepper once the product has
 * a cart line. Increment disables at the stock limit with an "Only X left"
 * caption; decrement at qty 1 removes the line (server-side qty 0).
 */

export interface StepperProduct {
  /** Available stock; null/undefined = unknown → unbounded. */
  available?: number | null;
}

export interface StepperState {
  /** 'add' → render the plain + Cart button; 'stepper' → render − qty +. */
  mode: 'add' | 'stepper';
  qty: number;
  canDec: boolean;
  canInc: boolean;
  /** Inline caption when increment is stock-blocked ('' otherwise). */
  caption: string;
}

const MAX_QTY = 99;

export function stepperState(
  product: StepperProduct,
  cartQty: number,
): StepperState {
  const qty = Math.max(0, Math.min(MAX_QTY, cartQty));
  if (qty === 0) {
    return { mode: 'add', qty: 0, canDec: false, canInc: true, caption: '' };
  }
  const available = product.available;
  const stockCapped =
    available != null && Number.isFinite(available) && qty >= available;
  const hardCapped = qty >= MAX_QTY;
  const canInc = !stockCapped && !hardCapped;
  // available 0 = out of stock: "Only 0 left" reads like a bug, say what it is
  const caption = stockCapped
    ? available === 0
      ? 'Out of stock'
      : `Only ${available} left`
    : '';
  return {
    mode: 'stepper',
    qty,
    canDec: true,
    canInc,
    caption,
  };
}
