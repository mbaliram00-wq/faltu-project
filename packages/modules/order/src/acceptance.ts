/**
 * Substitution V2 (Roadmap Phase 5-lite): cohort acceptance learning.
 * Pair stats (from→to) come from a KV (Redis hash in monolith; injected in tests).
 * Ranking blends price proximity with cohort acceptance rate; an optional LLM
 * rerank seam (AI Gateway) is applied last.
 */

export interface SubstitutionCandidate {
  productId: string;
  pricePaisa: number;
  category: string | null;
  name?: string | null;
}

export interface PairStats { offered: number; accepted: number }

export interface PairStatsKv {
  /** {fromProductId: {toProductId: PairStats}} */
  getPairStats(fromProductId: string): Promise<Record<string, PairStats>>;
  /** bump a stat (offered/accepted) for from→to. */
  bump(fromProductId: string, toProductId: string, stat: 'offered' | 'accepted'): Promise<void>;
}

/** Deterministic V2 rank: price proximity primary, acceptance rate boost (0..1 blend). */
export function rankCandidates(
  candidates: SubstitutionCandidate[],
  origPricePaisa: number,
  statsByTo: Record<string, PairStats>,
): (SubstitutionCandidate & { acceptanceRate: number; score: number })[] {
  return candidates
    .map((c) => {
      const s = statsByTo[c.productId];
      const acceptanceRate = s && s.offered > 0 ? s.accepted / s.offered : 0;
      const priceDist = Math.abs(c.pricePaisa - origPricePaisa) / Math.max(origPricePaisa, 1);
      const score = (1 - Math.min(priceDist, 1)) * 0.7 + acceptanceRate * 0.3;
      return { ...c, acceptanceRate, score };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * Deterministic dietary/context rerank (LLM fallback — roadmap "LLM-Enhanced
 * Substitution V2"): veg-preference fit, price comfort band, acceptance.
 * Monolith wires this as the default `rerankCandidates`; an LLM adapter
 * (ai-gateway) can replace it later without changing the seam.
 */
export interface DietContext {
  /** original item name — used for keyword fit (milk→milk, paneer→paneer…) */
  name?: string | null;
  /** buyer veg preference (default false = no restriction) */
  vegOnly?: boolean;
  /** how far above original price is acceptable, as fraction (default 0.25) */
  comfortBandPct?: number;
}

const VEG_KEYWORDS = /\b(veg|paneer|tofu|dal|lentil|soy|vegetable|salad|raita|idli|dosa|aloo|poha|upma)\b/i;

export function vegFit(name: string | null | undefined): 'veg' | 'nonveg' | 'unknown' {
  if (!name) return 'unknown';
  if (/\b(chicken|mutton|fish|prawn|egg|biryani|kebab|tandoori|sausage|bacon|ham|pork|beef)\b/i.test(name)) {
    return 'nonveg';
  }
  if (VEG_KEYWORDS.test(name)) return 'veg';
  return 'unknown';
}

export function dietaryRerank(
  candidates: (SubstitutionCandidate & { acceptanceRate: number; score: number })[],
  orig: { pricePaisa: number; name?: string | null },
  ctx: DietContext = {},
): (SubstitutionCandidate & { acceptanceRate: number; score: number })[] {
  const band = ctx.comfortBandPct ?? 0.25;
  const maxPrice = Math.round(orig.pricePaisa * (1 + band));
  const origVeg = vegFit(orig.name);
  return candidates
    .map((c) => {
      let adj = 0;
      if (ctx.vegOnly && vegFit(c.name) === 'nonveg') adj -= 0.3;
      if (origVeg === 'veg' && vegFit(c.name) === 'nonveg') adj -= 0.15;
      if (c.pricePaisa <= maxPrice) adj += 0.05;
      if (c.pricePaisa > orig.pricePaisa * 1.3) adj -= 0.1;
      return { ...c, score: Math.max(0, c.score + adj) };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * Reorder ranked candidates per an LLM response (JSON array of productIds,
 * e.g. `["p1","p3"]` or `[]` for "none fit"). Unknown ids keep deterministic
 * order, appended after the LLM's picks. Empty/parse-failure → original order.
 */
export function llmRankReorder(
  llmText: string,
  ranked: (SubstitutionCandidate & { acceptanceRate: number; score: number })[],
): (SubstitutionCandidate & { acceptanceRate: number; score: number })[] {
  const m = llmText.match(/\[[^\]]*\]/);
  if (!m) return ranked;
  try {
    const ids: unknown = JSON.parse(m[0]);
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) return ranked;
    const wanted = ids as string[];
    const byId = new Map(ranked.map((c) => [c.productId, c]));
    const picked = wanted.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c);
    const rest = ranked.filter((c) => !wanted.includes(c.productId));
    return [...picked, ...rest];
  } catch {
    return ranked;
  }
}

/** In-memory pair stats for tests (monolith uses Redis hash). */
export function memPairStatsKv(): PairStatsKv & { stats: Map<string, Record<string, PairStats>> } {
  const stats = new Map<string, Record<string, PairStats>>();
  return {
    stats,
    async getPairStats(from) {
      return stats.get(from) ?? {};
    },
    async bump(from, to, stat) {
      const map = stats.get(from) ?? {};
      const cur = map[to] ?? { offered: 0, accepted: 0 };
      cur[stat] += 1;
      map[to] = cur;
      stats.set(from, map);
    },
  };
}
