/**
 * Checkout coupon screen — validate, apply, display discount.
 * `CHECKOUT_SECTIONS.review.requiredFields` includes 'orderSummary';
 * this module handles the coupon sub-field. Money in paisa (ADR-005).
 */

export interface CouponInput {
  code: string;
  /** Current order total in paisa; coupon may enforce a minimum. */
  orderTotalPaisa: number;
}

export interface CouponResult {
  ok: boolean;
  /** Discount in paisa applied; 0 when ok=false. */
  discountPaisa: number;
  /** Stable live-region copy. */
  statusText: string;
  /** Only present when ok=false; consumer renders inline. */
  errorText: string;
}

const KNOWN: Record<string, { discountPaisa: number; minOrderPaisa: number; expiresAt: string }> = {
  WELCOME100: { discountPaisa: 100, minOrderPaisa: 0, expiresAt: '2026-12-31T00:00:00Z' },
  FLAT50:    { discountPaisa: 50,  minOrderPaisa: 199, expiresAt: '2026-12-31T00:00:00Z' },
  SAVE10PCT: { discountPaisa: 0, minOrderPaisa: 499, expiresAt: '2026-12-31T00:00:00Z' },
};

const PCT_RE = /(\d+)PCT$/;

export function applyCoupon(input: CouponInput, now: string = new Date().toISOString()): CouponResult {
  const code = input.code.trim().toUpperCase();
  if (code.length === 0) {
    return { ok: false, discountPaisa: 0, statusText: 'No coupon entered', errorText: 'Enter a coupon code' };
  }
  const entry = KNOWN[code];
  if (!entry) {
    return { ok: false, discountPaisa: 0, statusText: `Unknown coupon: ${code}`, errorText: 'Invalid coupon code' };
  }
  if (new Date(now).getTime() > new Date(entry.expiresAt).getTime()) {
    return { ok: false, discountPaisa: 0, statusText: `${code} has expired`, errorText: 'This coupon has expired' };
  }
  if (input.orderTotalPaisa < entry.minOrderPaisa) {
    const msg = `Minimum order ₹${(entry.minOrderPaisa / 100).toFixed(0)} required`;
    return { ok: false, discountPaisa: 0, statusText: msg, errorText: msg };
  }
  // Percentage coupons: e.g. SAVE10PCT = 10% off, floored to paisa
  const pctMatch = code.match(PCT_RE);
  const discount = pctMatch
    ? Math.floor(input.orderTotalPaisa * (parseInt(pctMatch[1]!, 10) / 100))
    : entry.discountPaisa;
  return {
    ok: true,
    discountPaisa: discount,
    statusText: `₹${(discount / 100).toFixed(discount % 100 === 0 ? 0 : 2)} off applied`,
    errorText: '',
  };
}
