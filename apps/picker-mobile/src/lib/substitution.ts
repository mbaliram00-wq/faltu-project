/**
 * Substitution decision support.
 *
 * TRUTHFULNESS: the backend returns candidates with a score and a price, and
 * enforces that substitution is only allowed while the order is PICKING. There
 * is **no customer substitution-preference field** on the order, so this module
 * never claims "customer allows substitutes" — it presents what is real and
 * leaves the decision to the picker.
 *
 * Pure and tested.
 */

import type { StoreProduct } from '@faltu/api-client';

/** Shape of `GET /orders/:id/substitute-candidates`. */
export interface RawCandidate {
  productId: string;
  pricePaisa: number;
  category?: string | null;
  acceptanceRate?: number;
  score: number;
}

export interface SubstituteCandidate {
  productId: string;
  /** Resolved display name, falling back to a short id when unknown. */
  name: string;
  pricePaisa: number;
  category: string | null;
  score: number;
  /** Price change versus the original line. */
  priceDeltaPaisa: number;
  /** Stock the store currently reports. */
  available: number;
  /** In stock right now — a candidate that cannot be picked is not a candidate. */
  inStock: boolean;
  sameCategory: boolean;
}

export interface CandidateContext {
  originalProductId: string;
  originalPricePaisa: number;
  originalCategory?: string | null;
}

export function shapeCandidate(
  raw: RawCandidate,
  ctx: CandidateContext,
  products: Map<string, StoreProduct>,
  availableOf: (productId: string) => number,
): SubstituteCandidate {
  const productId = String(raw.productId);
  const p = products.get(productId);
  const available = Math.max(0, availableOf(productId));
  const category = (p?.category ?? raw.category ?? null) || null;
  const pricePaisa = Number(p?.pricePaisa ?? raw.pricePaisa ?? 0);

  return {
    productId,
    name: p?.name ?? `Item ${productId.slice(0, 8)}`,
    pricePaisa,
    category,
    score: Number(raw.score ?? 0),
    priceDeltaPaisa: pricePaisa - ctx.originalPricePaisa,
    available,
    inStock: available > 0,
    sameCategory: Boolean(category && ctx.originalCategory && category === ctx.originalCategory),
  };
}

/**
 * Rank candidates for the picker: in-stock first, then the engine's own score,
 * then the smallest price change. Never hide the price delta.
 */
export function rankCandidates(candidates: SubstituteCandidate[]): SubstituteCandidate[] {
  return [...candidates].sort((a, b) => {
    if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return Math.abs(a.priceDeltaPaisa) - Math.abs(b.priceDeltaPaisa);
  });
}

export function shapeCandidates(
  raw: RawCandidate[],
  ctx: CandidateContext,
  products: Map<string, StoreProduct>,
  availableOf: (productId: string) => number,
): SubstituteCandidate[] {
  return rankCandidates(
    raw
      // A candidate equal to the original is not a substitution.
      .filter((c) => String(c.productId) !== ctx.originalProductId)
      .map((c) => shapeCandidate(c, ctx, products, availableOf)),
  );
}

/** The candidate the picker should see first, or null when nothing is usable. */
export function bestMatch(candidates: SubstituteCandidate[]): SubstituteCandidate | null {
  return candidates.find((c) => c.inStock) ?? null;
}

/** One-line summary of what the substitution does to the order total. */
export function substitutionImpact(candidate: SubstituteCandidate): string {
  if (candidate.priceDeltaPaisa === 0) return 'Same price';
  const dir = candidate.priceDeltaPaisa > 0 ? 'costs more' : 'costs less';
  const abs = Math.abs(candidate.priceDeltaPaisa);
  return `${dir} by ₹${(abs / 100).toFixed(2)}`;
}
