/**
 * S2.4 — Smart substitution approval V1 (deterministic, no ML).
 * Candidate scoring: same product name tokens first, then price proximity.
 * Returns the best candidate for an Accept/Reject card.
 */

export interface OrderItem {
  productId: string;
  name: string;
  quantity: number;
  unitPaisa: number;
}

export interface SubstitutionCandidate {
  productId: string;
  name: string;
  unitPaisa: number;
}

export interface SubstitutionCard {
  productId: string;
  name: string;
  priceDiffPaisa: number;
  priceUpPaisa: number;
  reason: string;
}

function tokens(name: string): string[] {
  return name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
}

export function substitutionCard(
  item: OrderItem,
  candidates: SubstitutionCandidate[],
): SubstitutionCard {
  if (candidates.length === 0) throw new Error('substitution candidates must not be empty');
  const want = tokens(item.name);
  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const got = tokens(c.name);
    const shared = got.filter((t) => want.includes(t)).length;
    const priceGap = Math.abs(c.unitPaisa - item.unitPaisa);
    const priceScore = priceGap === 0 ? 50 : Math.max(0, 50 - priceGap / 10);
    const score = shared * 20 + priceScore;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  const priceDiffPaisa = best.unitPaisa - item.unitPaisa;
  const shared = tokens(best.name).filter((t) => want.includes(t)).length;
  const reason =
    shared > 0
      ? best.unitPaisa <= item.unitPaisa
        ? 'same product, cheaper'
        : 'same product, pricier'
      : 'different brand';
  return {
    productId: best.productId,
    name: best.name,
    priceDiffPaisa,
    priceUpPaisa: Math.max(0, priceDiffPaisa),
    reason,
  };
}
