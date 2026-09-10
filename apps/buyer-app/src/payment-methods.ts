/**
 * Saved payment methods — pick default card / UPI at checkout.
 * `CHECKOUT_SECTIONS.payment.requiredFields` includes 'paymentMethod';
 * this module owns the view-model for the method picker.
 * Card display-mask shows last 4 digits only (PCI safe).
 */

export interface SavedMethod {
  id: string;
  kind: 'card' | 'upi' | 'wallet';
  /** Last 4 of PAN or UPI VPA handle; safe to render. */
  display: string;
  /** ISO timestamp of last successful use; most-recent wins as default. */
  lastUsedAt: string | null;
  isDefault: boolean;
}

export interface PaymentMethodsView {
  methods: SavedMethod[];
  defaultId: string | null;
  /** Stable live-region copy. */
  statusText: string;
}

/** Mask a 16-digit card number to last 4. */
export function maskCard(pan: string): string {
  const digits = pan.replace(/\D/g, '');
  if (digits.length < 4) return digits;
  return `**** ${digits.slice(-4)}`;
}

export function paymentMethods(
  methods: SavedMethod[],
  now: string = new Date().toISOString(),
): PaymentMethodsView {
  const active = methods.filter((m) => m.isDefault || m.lastUsedAt != null);
  const sorted = [...active].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    const aTime = a.lastUsedAt ? new Date(a.lastUsedAt).getTime() : 0;
    const bTime = b.lastUsedAt ? new Date(b.lastUsedAt).getTime() : 0;
    return bTime - aTime;
  });
  if (sorted.length === 0) {
    return { methods: [], defaultId: null, statusText: 'No saved payment methods' };
  }
  const defaultId = sorted[0]!.id;
  return {
    methods: sorted,
    defaultId,
    statusText: sorted.length === 1 ? '1 payment method' : `${sorted.length} payment methods`,
  };
}
