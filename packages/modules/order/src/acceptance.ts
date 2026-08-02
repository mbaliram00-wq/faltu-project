/**
 * Substitution V2 (Roadmap Phase 5-lite): cohort acceptance learning.
 * Pair stats (from→to) come from a KV (Redis hash in monolith; injected in tests).
 * Ranking blends price proximity with cohort acceptance rate; an optional LLM
 * rerank seam (AI Gateway) is applied last.
 */

export type SubstitutionCandidate = {
  productId: string;
  pricePaisa: number;
  category: string | null;
  name?: string | null;
};

export type PairStats = { offered: number; accepted: number };

export type PairStatsKv = {
  /** {fromProductId: {toProductId: PairStats}} */
  getPairStats(fromProductId: string): Promise<Record<string, PairStats>>;
  /** bump a stat (offered/accepted) for from→to. */
  bump(fromProductId: string, toProductId: string, stat: 'offered' | 'accepted'): Promise<void>;
};

/** Deterministic V2 rank: price proximity primary, acceptance rate boost (0..1 blend). */
export function rankCandidates(
  candidates: SubstitutionCandidate[],
  origPricePaisa: number,
  statsByTo: Record<string, PairStats>,
): Array<SubstitutionCandidate & { acceptanceRate: number; score: number }> {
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
