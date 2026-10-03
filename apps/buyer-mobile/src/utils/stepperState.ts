export interface StepperProduct {
  available?: number | null;
}
export interface StepperState {
  mode: 'add' | 'stepper';
  qty: number;
  canDec: boolean;
  canInc: boolean;
  caption: string;
}
const MAX_QTY = 99;
export function stepperState(product: StepperProduct, cartQty: number): StepperState {
  const qty = Math.max(0, Math.min(MAX_QTY, cartQty));
  if (qty === 0) return { mode: 'add', qty: 0, canDec: false, canInc: true, caption: '' };
  const available = product.available;
  const stockCapped = available != null && Number.isFinite(available) && qty >= available;
  const hardCapped = qty >= MAX_QTY;
  const canInc = !stockCapped && !hardCapped;
  // available 0 = out of stock: "Only 0 left" reads like a bug, say what it is
  const caption = stockCapped ? (available === 0 ? 'Out of stock' : `Only ${available} left`) : '';
  return { mode: 'stepper', qty, canDec: true, canInc, caption };
}
