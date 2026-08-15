/**
 * A.2 — Semantic search RRF fusion (Reciprocal Rank Fusion). Pure math for
 * the Search service adapter (:3010/Typesense); BM25 + vector lists fuse
 * with k=60, weighted per query type.
 */

export interface FusionScore {
  id: string;
  score: number;
}

/** RRF: score(doc) = Σ 1/(k + rank). k=60 is the fusion standard. */
export function rrfFusion(lists: string[][], k = 60): FusionScore[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    for (const [rank, id] of list.entries()) {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
    }
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score);
}

export type QueryType = 'navigational' | 'exploratory' | 'exact';

export const QUERY_TYPE_WEIGHTS: Record<QueryType, { bm25: number; vector: number }> = {
  navigational: { bm25: 0.7, vector: 0.3 },
  exploratory: { bm25: 0.4, vector: 0.6 },
  exact: { bm25: 0.85, vector: 0.15 },
};

const LOCATION_WORDS = new Set(['sector', 'nagar', 'market', 'road', 'colony', 'street', 'bazar']);
const INTENT_WORDS = new Set(['quick', 'dinner', 'lunch', 'breakfast', 'ideas', 'snacks', 'healthy', 'party']);

/** Query-type detection: brand+location → navigational; intent words without
 * brand → exploratory; catalog name match → exact. */
export function detectQueryType(
  query: string,
  brandWords: string[],
  locationWords: string[] = [...LOCATION_WORDS],
  catalogNames: string[] = [],
): QueryType {
  const q = query.toLowerCase();
  const brandHit = brandWords.some((b) => q.includes(b.toLowerCase()));
  const locHit = locationWords.some((l) => q.includes(l));
  const catalogHit = catalogNames.some((n) => q.includes(n.toLowerCase()));
  if (catalogHit) return 'exact';
  if (brandHit || locHit) return 'navigational';
  if ([...INTENT_WORDS].some((w) => new RegExp(`\\b${w}\\b`).test(q))) return 'exploratory';
  return 'exact';
}

export function fusionWeights(type: QueryType): { bm25: number; vector: number } {
  return QUERY_TYPE_WEIGHTS[type];
}

export function combineFusion(bm25Score: number, vectorScore: number, weights: { bm25: number; vector: number }): number {
  return bm25Score * weights.bm25 + vectorScore * weights.vector;
}
