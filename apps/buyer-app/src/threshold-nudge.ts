/**
 * Threshold nudges — encourage the user to cross a cart-value threshold
 * (free delivery, discount unlock, freebie tier). Pure; copy is returned
 * as data so the consumer can render in any language and a11y region.
 *
 * ponytail: the module owns math + copy. The consumer owns the live region,
 * icon, and where the nudge is shown.
 */

export interface ThresholdOffer {
  /** "free delivery", "15% off", "free dessert". */
  kind: 'free-delivery' | 'discount' | 'freebie';
  /** Cart value (paisa) the user must reach to unlock. */
  thresholdPaisa: number;
  /** Display label for the reward, e.g. "Free delivery", "15% off". */
  reward: string;
}

export interface NudgeView {
  /** True when the cart has crossed the threshold; nudge should hide. */
  unlocked: boolean;
  /** Paisa short of the threshold; 0 if unlocked. */
  shortByPaisa: number;
  /** Copy: "Add ₹82 more for free delivery" / "✓ Free delivery unlocked". */
  message: string;
  /** Progress 0..1 toward the threshold. */
  progress: number;
}

export function thresholdNudge(
  cartPaisa: number,
  offers: ThresholdOffer[],
): NudgeView | null {
  if (offers.length === 0) return null;
  const next = offers
    .filter((o) => o.thresholdPaisa > cartPaisa)
    .sort((a, b) => a.thresholdPaisa - b.thresholdPaisa)[0];
  if (!next) {
    return {
      unlocked: true,
      shortByPaisa: 0,
      message: 'All offers unlocked',
      progress: 1,
    };
  }
  const shortByPaisa = next.thresholdPaisa - cartPaisa;
  const progress = Math.max(0, Math.min(1, cartPaisa / next.thresholdPaisa));
  const reward = next.reward;
  const rupeeStr = `₹${Math.ceil(shortByPaisa / 100)}`;
  const message =
    next.kind === 'free-delivery'
      ? `Add ${rupeeStr} more for free delivery`
      : next.kind === 'discount'
        ? `Add ${rupeeStr} more to unlock ${reward}`
        : `Add ${rupeeStr} more to get ${reward}`;
  return { unlocked: false, shortByPaisa, message, progress };
}
