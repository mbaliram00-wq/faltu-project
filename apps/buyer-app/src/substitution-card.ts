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

/** B.1 — deterministic substitution score: 0.6·cosine + 0.3·price + 0.1·brand.
 * Embedding cosine is proxied by token Jaccard until Qwen2 index is wired.
 * Size tokens (500g, 1l) are stripped from the cosine side — pack size already
 * shows up in the price term, keeping same-brand picks comparable. */
const SIZE_TOKEN = /^\d+(\.\d+)?[a-z]{1,3}$|^(g|kg|ml|l|litre|pack|pcs|dozen)$/;
export function substitutionScore(item: OrderItem, c: SubstitutionCandidate): number {
  const a = tokens(item.name).filter((t) => !SIZE_TOKEN.test(t));
  const b = tokens(c.name).filter((t) => !SIZE_TOKEN.test(t));
  const shared = a.filter((t) => b.includes(t)).length;
  const cosine = shared / Math.max(1, new Set([...a, ...b]).size);
  const span = Math.max(item.unitPaisa, c.unitPaisa);
  const price = span === 0 ? 1 : 1 - Math.abs(c.unitPaisa - item.unitPaisa) / span;
  const brand = a[0] === b[0] ? 1 : 0;
  return 0.6 * cosine + 0.3 * price + 0.1 * brand;
}

export function substitutionCard(
  item: OrderItem,
  candidates: SubstitutionCandidate[],
): SubstitutionCard {
  if (candidates.length === 0) throw new Error('substitution candidates must not be empty');
  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const score = substitutionScore(item, c);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  const priceDiffPaisa = best.unitPaisa - item.unitPaisa;
  const shared = tokens(best.name).filter((t) => tokens(item.name).includes(t)).length;
  const sameBrand = tokens(best.name)[0] === tokens(item.name)[0];
  const reason =
    shared > 0 && sameBrand
      ? best.unitPaisa <= item.unitPaisa
        ? 'same product, cheaper'
        : 'same product, pricier'
      : 'similar, different brand';
  return {
    productId: best.productId,
    name: best.name,
    priceDiffPaisa,
    priceUpPaisa: Math.max(0, priceDiffPaisa),
    reason,
  };
}
