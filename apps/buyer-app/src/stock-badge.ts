/**
 * Stock / availability badge.
 * Maps stock state to a display label, urgency tone, and ARIA text.
 * Honest: never fakes scarcity. "Only 2 left" only shown when the
 * store actually reports stock = 2 (server-side ground truth).
 */

export type StockState = 'in-stock' | 'low' | 'oos' | 'back-soon';

export interface StockBadge {
  state: StockState;
  /** Short label, e.g. "Only 2 left" / "Temporarily unavailable" / "Back in stock". */
  label: string;
  /** ARIA label; slightly longer for screen readers. */
  ariaLabel: string;
  /** UI tone for color tokens. */
  tone: 'success' | 'warning' | 'danger' | 'info';
}

export function stockBadge(stock: number, restockEta: string | null = null): StockBadge {
  if (stock <= 0) {
    if (restockEta) {
      return {
        state: 'back-soon',
        label: 'Back soon',
        ariaLabel: `Temporarily unavailable. Back ${restockEta}.`,
        tone: 'info',
      };
    }
    return {
      state: 'oos',
      label: 'Unavailable',
      ariaLabel: 'Currently out of stock',
      tone: 'danger',
    };
  }
  if (stock <= 3) {
    return {
      state: 'low',
      label: `Only ${stock} left`,
      ariaLabel: `Only ${stock} left in stock. Order soon.`,
      tone: 'warning',
    };
  }
  return {
    state: 'in-stock',
    label: 'In stock',
    ariaLabel: 'In stock',
    tone: 'success',
  };
}
