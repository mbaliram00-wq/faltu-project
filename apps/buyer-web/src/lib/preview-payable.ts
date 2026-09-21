/** Cart/checkout display estimate. Must match createOrder: subtotal + fee + tip − discount. No client tax. */
export function previewPayablePaisa(
  subtotalPaisa: number,
  feePaisa: number,
  tipPaisa: number,
  discountPaisa = 0,
): number {
  return Math.max(0, subtotalPaisa + feePaisa + tipPaisa - discountPaisa);
}
