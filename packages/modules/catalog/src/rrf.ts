/**
 * Hybrid Search Fusion (Roadmap Phase 2.5, SEARCH_ARCHITECTURE.md):
 * Reciprocal Rank Fusion (RRF, k=60) over BM25 lexical + vector ANN semantic
 * rankings, with per-query-type weights (navigational 70% lexical,
 * exploratory 60% semantic). Pure TS — retrievers injected; Typesense/HNSW
 * wiring lives in catalog at composition time.
 */

export interface RankedItem {
  id: string;
  /** 1-based rank within the engine's result list */
  rank: number;
  /** engine's raw score (unused by RRF — kept for tie-break/debug) */
  score?: number;
}

export type QueryType = 'navigational' | 'exploratory';

export interface FusionConfig {
  /** RRF k constant — SEARCH_ARCHITECTURE pins 60 */
  k?: number;
  /** per-query-type engine weights (must sum to 1) */
  weights?: Record<QueryType, { lexical: number; semantic: number }>;
}

export const DEFAULT_FUSION_CONFIG: Required<FusionConfig> = {
  k: 60,
  weights: {
    navigational: { lexical: 0.7, semantic: 0.3 },
    exploratory: { lexical: 0.4, semantic: 0.6 },
  },
};

export interface FusedResult {
  id: string;
  score: number;
  lexicalScore: number;
  semanticScore: number;
  rank: number;
}

/**
 * RRF: doc score = Σ weight_engine · 1/(k + rank_engine). Docs present in
 * both engines beat single-engine matches; rank ties broken by raw score sum.
 */
export function reciprocalRankFusion(
  lexical: RankedItem[],
  semantic: RankedItem[],
  config: FusionConfig = {},
): FusedResult[] {
  const { k, weights } = { ...DEFAULT_FUSION_CONFIG, ...config };
  const w = weights ?? DEFAULT_FUSION_CONFIG.weights;
  const byId = new Map<string, FusedResult>();
  const raw = new Map<string, number>();
  const push = (list: RankedItem[], engine: 'lexical' | 'semantic', weight: number) => {
    for (const item of list) {
      const existing = byId.get(item.id);
      const contribution = weight * (1 / (k! + item.rank));
      const lex = engine === 'lexical' ? contribution : (existing?.lexicalScore ?? 0);
      const sem = engine === 'semantic' ? contribution : (existing?.semanticScore ?? 0);
      byId.set(item.id, {
        id: item.id,
        score: (existing?.score ?? 0) + contribution,
        lexicalScore: lex,
        semanticScore: sem,
        rank: 0,
      });
      raw.set(item.id, (raw.get(item.id) ?? 0) + (item.score ?? 0));
    }
  };
  // per-query-type weights default to navigational unless caller classifies
  const use = w.navigational;
  push(lexical, 'lexical', use.lexical);
  push(semantic, 'semantic', use.semantic);
  return [...byId.values()]
    .map((r, i) => ({ ...r, rank: i + 1 }))
    .sort((a, b) => b.score - a.score || raw.get(b.id)! - raw.get(a.id)!)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * Weighted fusion with query-type classification: navigational → lexical
 * heavy, exploratory → semantic heavy. Callers pass classified types; the
 * standalone `classifyQueryType` heuristic covers the common split.
 */
export function fusedByQueryType(
  lexical: RankedItem[],
  semantic: RankedItem[],
  queryType: QueryType,
  config: FusionConfig = {},
): FusedResult[] {
  const { k, weights } = { ...DEFAULT_FUSION_CONFIG, ...config };
  const w = (weights ?? DEFAULT_FUSION_CONFIG.weights)[queryType];
  const byId = new Map<string, FusedResult>();
  const raw = new Map<string, number>();
  const push = (list: RankedItem[], engine: 'lexical' | 'semantic', weight: number) => {
    for (const item of list) {
      const existing = byId.get(item.id);
      const contribution = weight * (1 / (k! + item.rank));
      byId.set(item.id, {
        id: item.id,
        score: (existing?.score ?? 0) + contribution,
        lexicalScore: engine === 'lexical' ? contribution : (existing?.lexicalScore ?? 0),
        semanticScore: engine === 'semantic' ? contribution : (existing?.semanticScore ?? 0),
        rank: 0,
      });
      raw.set(item.id, (raw.get(item.id) ?? 0) + (item.score ?? 0));
    }
  };
  push(lexical, 'lexical', w.lexical);
  push(semantic, 'semantic', w.semantic);
  return [...byId.values()]
    .sort((a, b) => b.score - a.score || raw.get(b.id)! - raw.get(a.id)!)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * Deterministic query-type heuristic (ponytail: naive keyword split; upgrade
 * to LLM classification when embedding infra lands — SEARCH_ARCHITECTURE
 * keeps it configurable for experiments).
 */
const NAVIGATIONAL_RE = /\b(nike|apple|mcdonald|dominos|samsung|puma|adidas)\b/i;
const EXPLORATORY_RE = /\b(near me|under|below|cheap|best|healthy|for dinner|tonight|vegetarian|veg|non-veg)\b/i;

export function classifyQueryType(query: string): QueryType {
  const q = query.trim();
  if (!q) return 'navigational';
  if (NAVIGATIONAL_RE.test(q)) return 'navigational';
  if (EXPLORATORY_RE.test(q)) return 'exploratory';
  // short + no spaces → product lookup; natural language → exploratory
  return q.split(/\s+/).length <= 2 ? 'navigational' : 'exploratory';
}

export interface SearchRetrievers {
  lexical(query: string, opts: { limit: number }): Promise<RankedItem[]>;
  semantic(query: string, opts: { limit: number }): Promise<RankedItem[]>;
}

/** Orchestration seam: catalog wires Typesense + HNSW/Qwen2 here. */
export async function hybridSearch(
  retrievers: SearchRetrievers,
  query: string,
  opts: { limit?: number; queryType?: QueryType; config?: FusionConfig } = {},
): Promise<FusedResult[]> {
  const limit = opts.limit ?? 50;
  const queryType = opts.queryType ?? classifyQueryType(query);
  const [lexical, semantic] = await Promise.all([
    retrievers.lexical(query, { limit }),
    retrievers.semantic(query, { limit }),
  ]);
  return fusedByQueryType(lexical, semantic, queryType, opts.config);
}
