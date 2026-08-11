import type { StoreProduct } from './types.js';
import { embedText } from './embeddings.js';
import { hybridSearch } from '@faltu/modules/search-rrf';

const COLLECTION = 'products';

export interface TypesenseConfig {
  url: string;
  apiKey: string;
}

/** Read from process env so catalog stays free of @faltu/utils env bootstrap. */
export function getTypesenseConfig(): TypesenseConfig | null {
  const raw = process.env['TYPESENSE_URL']?.trim();
  if (!raw) return null;
  const url = raw.replace(/\/$/, '');
  const apiKey = process.env['TYPESENSE_API_KEY']?.trim() || 'xyz';
  return { url, apiKey };
}

// ponytail: single-trial half-open instead of N concurrent (spec 18.3 Search→Catalog 10/15s/5)
const BREAKER_FAILURE_THRESHOLD = 10;
const BREAKER_OPEN_MS = 15_000;

let breakerState: 'CLOSED' | 'OPEN' | 'HALF_OPEN' = 'CLOSED';
let breakerFailures = 0;
let breakerOpenedAt = 0;
let breakerTrialInFlight = false;

export function getBreakerState(): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
  return breakerState;
}

/** Test hook only. */
export function resetBreakerForTests(): void {
  breakerState = 'CLOSED';
  breakerFailures = 0;
  breakerOpenedAt = 0;
  breakerTrialInFlight = false;
}

function breakerAllow(): boolean {
  if (breakerState === 'OPEN') {
    if (Date.now() - breakerOpenedAt < BREAKER_OPEN_MS) return false;
    breakerState = 'HALF_OPEN';
  }
  if (breakerState === 'HALF_OPEN' && breakerTrialInFlight) return false;
  return true;
}

function breakerSuccess(): void {
  breakerState = 'CLOSED';
  breakerFailures = 0;
  breakerTrialInFlight = false;
}

function breakerFailure(): void {
  breakerTrialInFlight = false;
  if (breakerState === 'HALF_OPEN' || ++breakerFailures >= BREAKER_FAILURE_THRESHOLD) {
    breakerState = 'OPEN';
    breakerOpenedAt = Date.now();
  }
}

async function typesenseFetch(
  cfg: TypesenseConfig,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!breakerAllow()) throw new Error('typesense circuit open');
  if (breakerState === 'HALF_OPEN') breakerTrialInFlight = true;
  const headers: Record<string, string> = {
    'X-TYPESENSE-API-KEY': cfg.apiKey,
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    const res = await fetch(`${cfg.url}${path}`, { ...init, headers });
    if (res.ok) breakerSuccess();
    else breakerFailure();
    return res;
  } catch (err) {
    breakerFailure();
    throw err;
  }
}

/** Ensure products collection exists (idempotent). */
export async function ensureProductsCollection(cfg: TypesenseConfig): Promise<boolean> {
  const get = await typesenseFetch(cfg, `/collections/${COLLECTION}`);
  if (get.ok) return true;
  const create = await typesenseFetch(cfg, '/collections', {
    method: 'POST',
    body: JSON.stringify({
      name: COLLECTION,
      fields: [
        { name: 'id', type: 'string' },
        { name: 'storeId', type: 'string', facet: true },
        { name: 'name', type: 'string' },
        { name: 'description', type: 'string', optional: true },
        { name: 'pricePaisa', type: 'int32' },
        { name: 'category', type: 'string', facet: true, optional: true },
        { name: 'imageUrl', type: 'string', optional: true },
        { name: 'embedding', type: 'float32[]', optional: true },
      ],
      default_sorting_field: 'pricePaisa',
    }),
  });
  return create.ok || create.status === 409;
}

/** Upsert product docs (JSONL import). `embeddings` map optional — docs without
 * vectors are skipped by vector_query, so missing/`[]` simply costs no recall. */
export async function upsertProducts(
  cfg: TypesenseConfig,
  products: StoreProduct[],
  embeddings?: Record<string, number[]>,
): Promise<number> {
  if (products.length === 0) return 0;
  await ensureProductsCollection(cfg);
  const lines = products
    .map((p) =>
      JSON.stringify({
        id: p.id,
        storeId: p.storeId,
        name: p.name,
        description: p.description ?? '',
        pricePaisa: p.pricePaisa,
        category: p.category ?? '',
        ...(embeddings?.[p.id] ? { embedding: embeddings[p.id] } : {}),
      }),
    )
    .join('\n');
  const res = await typesenseFetch(
    cfg,
    `/collections/${COLLECTION}/documents/import?action=upsert`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: lines,
    },
  );
  if (!res.ok) return 0;
  const text = await res.text();
  // each line is a JSON result; count successes
  return text
    .split('\n')
    .filter(Boolean)
    .filter((line) => {
      try {
        return (JSON.parse(line) as { success?: boolean }).success !== false;
      } catch {
        return false;
      }
    }).length;
}

export interface TypesenseSearchResult {
  products: StoreProduct[];
  categories: { value: string; count: number }[];
}

interface SearchResponseBody {
  hits?: { document?: Record<string, unknown> }[];
  facet_counts?: { field_name?: string; counts?: { value?: string; count?: number }[] }[];
}

/** Shared hit→product + category-facet mapping for lexical and vector search. */
function parseSearchBody(body: SearchResponseBody, storeId: string): TypesenseSearchResult {
  const hits = body.hits ?? [];
  const products: StoreProduct[] = hits.map((h) => {
    const d = h.document ?? {};
    return {
      id: String(d['id'] ?? ''),
      storeId: String(d['storeId'] ?? storeId),
      name: String(d['name'] ?? ''),
      description: d['description'] != null ? String(d['description']) : null,
      pricePaisa: Number(d['pricePaisa'] ?? 0),
      category: d['category'] != null && d['category'] !== '' ? String(d['category']) : null,
      imageUrl: d['imageUrl'] != null && d['imageUrl'] !== '' ? String(d['imageUrl']) : null,
      available: null,
    };
  });
  const catFacet = body.facet_counts?.find((f) => f.field_name === 'category');
  const categories = (catFacet?.counts ?? [])
    .filter((c) => c.value && c.value !== '')
    .map((c) => ({ value: String(c.value), count: Number(c.count ?? 0) }));
  return { products, categories };
}

/** storeId + optional category → Typesense filter_by clause. */
function storeFilter(storeId: string, category?: string): string {
  const base = `storeId:=${storeId}`;
  return category?.trim()
    ? `${base} && category:=\`${category.trim()}\``
    : base;
}

/**
 * Search products. Returns null if Typesense unavailable / errors (caller falls back to Postgres).
 */
export async function searchTypesenseProducts(
  storeId: string,
  opts: { q?: string; category?: string },
  cfg: TypesenseConfig = getTypesenseConfig()!,
): Promise<TypesenseSearchResult | null> {
  if (!cfg) return null;
  try {
    const q = opts.q?.trim() || '*';
    const params = new URLSearchParams({
      q,
      query_by: 'name,description,category',
      filter_by: storeFilter(storeId, opts.category),
      per_page: '200',
      facet_by: 'category',
      max_facet_values: '50',
    });
    const res = await typesenseFetch(
      cfg,
      `/collections/${COLLECTION}/documents/search?${params.toString()}`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as SearchResponseBody;
    return parseSearchBody(body, storeId);
  } catch {
    return null;
  }
}

/** Vector ANN search — q ignored (embeddings carry intent), same store/category filter. */
export async function searchTypesenseSemantic(
  storeId: string,
  opts: { q?: string; category?: string },
  embedding: number[],
  cfg: TypesenseConfig,
): Promise<TypesenseSearchResult | null> {
  try {
    const params = new URLSearchParams({
      q: '*',
      filter_by: storeFilter(storeId, opts.category),
      per_page: '60',
      vector_query: `embedding:([${embedding.join(',')}], k: 60)`,
    });
    const res = await typesenseFetch(
      cfg,
      `/collections/${COLLECTION}/documents/search?${params.toString()}`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as SearchResponseBody;
    return parseSearchBody(body, storeId);
  } catch {
    return null;
  }
}

/** Fetch full docs for fused ids via one id:= filter call; caller re-orders
 * by the fused ranking (Typesense id:= hit order is not guaranteed). */
async function fetchTypesenseProductsByIds(
  storeId: string,
  ids: string[],
  cfg: TypesenseConfig,
): Promise<StoreProduct[] | null> {
  try {
    const params = new URLSearchParams({
      q: '*',
      filter_by: `${storeFilter(storeId)} && id:=[${ids.join(',')}]`,
      per_page: String(ids.length),
    });
    const res = await typesenseFetch(
      cfg,
      `/collections/${COLLECTION}/documents/search?${params.toString()}`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as SearchResponseBody;
    return parseSearchBody(body, storeId).products;
  } catch {
    return null;
  }
}

/**
 * Hybrid lexical+vector search (RRF, per-query-type weights). Returns null when
 * both engines miss — caller falls back to the plain BM25 path. embedText and
 * Typesense failures degrade to lexical-only ranking ([], never throw).
 */
export async function hybridSearchTypesense(
  storeId: string,
  opts: { q?: string; category?: string },
  cfg: TypesenseConfig,
): Promise<TypesenseSearchResult | null> {
  const q = opts.q?.trim() ?? '';
  if (!q) return null;
  try {
    const fused = await hybridSearch(
      {
        lexical: async (query) => {
          const res = await searchTypesenseProducts(storeId, { q: query, category: opts.category }, cfg);
          return res ? res.products.map((p, i) => ({ id: p.id, rank: i + 1 })) : [];
        },
        semantic: async (query) => {
          const embedding = await embedText(query);
          if (!embedding) return [];
          const res = await searchTypesenseSemantic(storeId, { q: query, category: opts.category }, embedding, cfg);
          return res ? res.products.map((p, i) => ({ id: p.id, rank: i + 1 })) : [];
        },
      },
      q,
      { limit: 60 },
    );
    if (fused.length === 0) return null;
    const docs = await fetchTypesenseProductsByIds(storeId, fused.slice(0, 60).map((f) => f.id), cfg);
    if (docs === null) return null;
    const byId = new Map(docs.map((p) => [p.id, p] as const));
    return {
      products: fused
        .map((f) => byId.get(f.id))
        .filter((p): p is StoreProduct => p !== undefined),
      categories: [],
    };
  } catch {
    return null;
  }
}
