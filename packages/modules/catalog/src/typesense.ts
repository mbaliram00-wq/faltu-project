import type { StoreProduct } from './types.js';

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
): Promise<globalThis.Response> {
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

// ponytail: only creates the collection — a pre-existing collection keeps its old
// schema and rejects new-field docs on import. Search profile is opt-in dev;
// recreate (`DELETE /collections/products` then reindex) when fields change.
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
        { name: 'brand', type: 'string', optional: true },
        { name: 'packSize', type: 'string', optional: true },
        { name: 'unit', type: 'string', optional: true },
        { name: 'mrpPaisa', type: 'int32', optional: true },
        { name: 'images', type: 'string[]', optional: true },
        { name: 'variantGroupId', type: 'string', optional: true },
        { name: 'variantLabel', type: 'string', optional: true },
        { name: 'veg', type: 'bool', optional: true },
        { name: 'embedding', type: 'float[]', optional: true },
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
        ...(p.imageUrl ? { imageUrl: p.imageUrl } : {}),
        ...(p.brand ? { brand: p.brand } : {}),
        ...(p.packSize ? { packSize: p.packSize } : {}),
        ...(p.unit ? { unit: p.unit } : {}),
        ...(typeof p.mrpPaisa === 'number' ? { mrpPaisa: p.mrpPaisa } : {}),
        ...(p.images && p.images.length > 0 ? { images: p.images } : {}),
        ...(p.variantGroupId ? { variantGroupId: p.variantGroupId } : {}),
        ...(p.variantLabel ? { variantLabel: p.variantLabel } : {}),
        ...(typeof p.veg === 'boolean' ? { veg: p.veg } : {}),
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
      brand: d['brand'] != null && d['brand'] !== '' ? String(d['brand']) : null,
      packSize: d['packSize'] != null && d['packSize'] !== '' ? String(d['packSize']) : null,
      unit: d['unit'] != null && d['unit'] !== '' ? String(d['unit']) : null,
      mrpPaisa: d['mrpPaisa'] != null ? Number(d['mrpPaisa']) : null,
      variantGroupId:
        d['variantGroupId'] != null && d['variantGroupId'] !== ''
          ? String(d['variantGroupId'])
          : null,
      variantLabel:
        d['variantLabel'] != null && d['variantLabel'] !== ''
          ? String(d['variantLabel'])
          : null,
      veg: typeof d['veg'] === 'boolean' ? d['veg'] : null,
      available: null,
    };
  });
  const catFacet = body.facet_counts?.find((f) => f.field_name === 'category');
  const categories = (catFacet?.counts ?? [])
    .filter((c) => c.value && c.value !== '')
    .map((c) => ({ value: String(c.value), count: Number(c.count ?? 0) }));
  return { products, categories };
}

/** storeId + optional category/brand → Typesense filter_by clause. */
function storeFilter(storeId: string, category?: string, brand?: string): string {
  const parts = [`storeId:=${storeId}`];
  if (category?.trim()) parts.push(`category:=\`${category.trim()}\``);
  if (brand?.trim()) parts.push(`brand:=\`${brand.trim()}\``);
  return parts.join(' && ');
}

/**
 * Search products. Returns null if Typesense unavailable / errors (caller falls back to Postgres).
 */
export async function searchTypesenseProducts(
  storeId: string,
  opts: { q?: string; category?: string; brand?: string },
  cfg: TypesenseConfig = getTypesenseConfig()!,
): Promise<TypesenseSearchResult | null> {
  if (!cfg) return null;
  try {
    const q = opts.q?.trim() || '*';
    const params = new URLSearchParams({
      q,
      query_by: 'name,description,category',
      filter_by: storeFilter(storeId, opts.category, opts.brand),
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

export interface TypesenseGlobalResult {
  products: StoreProduct[];
  categories: { value: string; count: number }[];
  /** Total matches for the filters (not page size). */
  total: number;
}

/**
 * Cross-store search over a mode-scoped store pool. Price filters ride in
 * `filter_by` so `found` stays exact; pagination is page/per_page.
 * Returns null on any failure (caller falls back to Postgres).
 */
export async function searchTypesenseGlobal(
  storeIds: string[],
  opts: {
    q?: string;
    category?: string;
    brand?: string;
    /** absent = relevance (Typesense _text_match). */
    sort?: string;
    minPricePaisa?: number;
    maxPricePaisa?: number;
    limit: number;
    offset: number;
  },
  cfg: TypesenseConfig = getTypesenseConfig()!,
): Promise<TypesenseGlobalResult | null> {
  if (!cfg) return null;
  if (storeIds.length === 0) return { products: [], categories: [], total: 0 };
  try {
    const filters = [`storeId:=[${storeIds.join(',')}]`];
    if (opts.category?.trim()) filters.push(`category:=\`${opts.category.trim()}\``);
    if (opts.brand?.trim()) filters.push(`brand:=\`${opts.brand.trim()}\``);
    if (opts.minPricePaisa !== undefined && Number.isFinite(opts.minPricePaisa)) {
      filters.push(`pricePaisa:>=${Math.floor(opts.minPricePaisa)}`);
    }
    if (opts.maxPricePaisa !== undefined && Number.isFinite(opts.maxPricePaisa)) {
      filters.push(`pricePaisa:<=${Math.floor(opts.maxPricePaisa)}`);
    }
    const q = opts.q?.trim() || '*';
    const explicitSort =
      opts.sort === 'price_asc'
        ? 'pricePaisa:asc'
        : opts.sort === 'price_desc'
          ? 'pricePaisa:desc'
          : opts.sort === 'name'
            ? 'name:asc'
            : undefined;
    // q=* has no text match to sort by — fall back to name so paging is stable.
    const sortBy = explicitSort ?? (q === '*' ? 'name:asc' : undefined);
    const params = new URLSearchParams({
      q,
      query_by: 'name,description,category',
      filter_by: filters.join(' && '),
      per_page: String(Math.min(250, Math.max(1, opts.limit))),
      page: String(Math.floor(Math.max(0, opts.offset) / Math.max(1, opts.limit)) + 1),
      facet_by: 'category',
      max_facet_values: '50',
      prefix: 'true',
    });
    if (sortBy) params.set('sort_by', sortBy);
    const res = await typesenseFetch(
      cfg,
      `/collections/${COLLECTION}/documents/search?${params.toString()}`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as SearchResponseBody & { found?: number };
    const parsed = parseSearchBody(body, '');
    return { ...parsed, total: Number(body.found ?? parsed.products.length) };
  } catch {
    return null;
  }
}


