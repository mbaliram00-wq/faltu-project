/**
 * Frequently-bought-together picker.
 * The consumer provides (a) the product being viewed, (b) the co-occurrence
 * counts from the order history aggregate, and (c) the current catalog.
 * Returns up to N suggestions with a one-line "why".
 *
 * ponytail: ranking is co-occurrence + price proximity. No ML.
 */

export interface FbtCandidate {
  productId: string;
  name: string;
  unitPaisa: number;
  /** How many orders include both this and the anchor. */
  coOccurrence: number;
}

export interface FbtSuggestion {
  productId: string;
  name: string;
  unitPaisa: number;
  /** "Bought together 12 times" / "Goes with your order". */
  reason: string;
  score: number;
}

export interface FbtOpts {
  max?: number;
  /** Co-occurrence minimum to surface (avoid noisy 1-count picks). */
  minCoOccurrence?: number;
}

export function frequentlyBoughtTogether(
  anchorPaisa: number,
  candidates: FbtCandidate[],
  opts: FbtOpts = {},
): FbtSuggestion[] {
  const max = opts.max ?? 3;
  const minCo = opts.minCoOccurrence ?? 2;
  return candidates
    .filter((c) => c.coOccurrence >= minCo)
    .map((c) => {
      const priceRatio = c.unitPaisa / Math.max(anchorPaisa, 1);
      const priceScore = priceRatio >= 0.2 && priceRatio <= 3 ? 1 : 0.5;
      const score = c.coOccurrence * priceScore;
      const reason =
        c.coOccurrence >= 10 ? `Bought together ${c.coOccurrence}+ times` : `Goes with your order`;
      return { productId: c.productId, name: c.name, unitPaisa: c.unitPaisa, reason, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}
