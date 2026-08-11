import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isUuid } from './service.js';
import { getBreakerState, getTypesenseConfig, resetBreakerForTests, searchTypesenseProducts } from './typesense.js';

vi.mock('@faltu/db', () => {
  const store = { findMany: vi.fn(), findUnique: vi.fn() };
  const product = { findMany: vi.fn() };
  return { prisma: { store, product } };
});

import { prisma } from '@faltu/db';
import {
  listStores,
  getStore,
  searchProducts,
  listStoreProducts,
  attachAvailableStock,
} from './service.js';

describe('isUuid', () => {
  it('accepts v4-shaped ids', () => {
    expect(isUuid('22222222-2222-4222-8222-222222222222')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
  });
});

describe('catalog service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env['TYPESENSE_URL'];
    delete process.env['TYPESENSE_API_KEY'];
  });

  it('listStores maps dates', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([
      {
        id: 's1',
        name: 'Demo',
        location: 'X',
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
    ] as never);
    const rows = await listStores();
    expect(rows[0]?.name).toBe('Demo');
    expect(rows[0]?.createdAt).toContain('2026');
    expect(rows[0]?.rating).toBeNull();
  });

  it('listStores attaches Stage 18 rating when hook provided', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([
      {
        id: 's1',
        name: 'Demo',
        location: 'X',
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
    ] as never);
    const rows = await listStores({
      getStoreRating: async (id) =>
        id === 's1' ? { average: 4.5, count: 2 } : null,
    });
    expect(rows[0]?.rating).toEqual({ average: 4.5, count: 2 });
  });

  it('Stage 64: listStores q filters name/location', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([] as never);
    await listStores({ q: 'gurg' });
    expect(prisma.store.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { name: { contains: 'gurg', mode: 'insensitive' } },
            { location: { contains: 'gurg', mode: 'insensitive' } },
          ],
        },
      }),
    );
  });

  it('Stage 63: searchProducts price_asc orderBy', async () => {
    delete process.env['TYPESENSE_URL'];
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p2',
        storeId: 's1',
        name: 'B',
        description: null,
        pricePaisa: 200,
        category: null,
      },
      {
        id: 'p1',
        storeId: 's1',
        name: 'A',
        description: null,
        pricePaisa: 100,
        category: null,
      },
    ] as never);
    await searchProducts('s1', { sort: 'price_asc' });
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { pricePaisa: 'asc' } }),
    );
  });

  it('Stage 71: searchProducts limit take', async () => {
    delete process.env['TYPESENSE_URL'];
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);
    await searchProducts('s1', { limit: 5 });
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 5 }),
    );
  });

  it('Stage 75: searchProducts price bounds filter', async () => {
    delete process.env['TYPESENSE_URL'];
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: 's1',
        name: 'Cheap',
        description: null,
        pricePaisa: 50,
        category: null,
      },
      {
        id: 'p2',
        storeId: 's1',
        name: 'Mid',
        description: null,
        pricePaisa: 150,
        category: null,
      },
      {
        id: 'p3',
        storeId: 's1',
        name: 'Dear',
        description: null,
        pricePaisa: 500,
        category: null,
      },
    ] as never);
    const r = await searchProducts('s1', { minPricePaisa: 100, maxPricePaisa: 200 });
    expect(r.products).toHaveLength(1);
    expect(r.products[0]?.name).toBe('Mid');
  });

  it('Stage 76: listStores limit', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([] as never);
    await listStores({ limit: 3 });
    expect(prisma.store.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 3 }),
    );
  });

  it('getStore null when missing', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue(null);
    expect(await getStore('22222222-2222-4222-8222-222222222222')).toBeNull();
  });

  it('getStore embeds rating', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'S',
      location: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const s = await getStore('22222222-2222-4222-8222-222222222222', {
      getStoreRating: async () => ({ average: 4, count: 1 }),
    });
    expect(s?.rating?.average).toBe(4);
  });

  it('searchProducts returns postgres backend when Typesense unset', async () => {
    delete process.env['TYPESENSE_URL'];
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: 's1',
        name: 'Milk',
        description: null,
        pricePaisa: 100,
        category: 'dairy',
      },
    ] as never);
    const r = await searchProducts('s1', { q: 'mil' });
    expect(r.backend).toBe('postgres');
    expect(r.products).toHaveLength(1);
    expect(r.products[0]?.available).toBeNull();
    expect(r.categories.some((c) => c.value === 'dairy')).toBe(true);
    expect(await listStoreProducts('s1')).toHaveLength(1);
  });

  it('searchProducts attaches Stage 24 available stock', async () => {
    delete process.env['TYPESENSE_URL'];
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: 's1',
        name: 'Milk',
        description: null,
        pricePaisa: 100,
        category: 'dairy',
      },
    ] as never);
    const r = await searchProducts(
      's1',
      { q: 'mil' },
      {
        getAvailableByProduct: async (_storeId, ids) => {
          const out: Record<string, number> = {};
          for (const id of ids) out[id] = 12;
          return out;
        },
      },
    );
    expect(r.products[0]?.available).toBe(12);
  });

  it('Stage 35: inStock filters out available=0', async () => {
    delete process.env['TYPESENSE_URL'];
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: 's1',
        name: 'Milk',
        description: null,
        pricePaisa: 100,
        category: 'dairy',
      },
      {
        id: 'p2',
        storeId: 's1',
        name: 'Eggs',
        description: null,
        pricePaisa: 50,
        category: 'dairy',
      },
    ] as never);
    const r = await searchProducts(
      's1',
      { inStock: true },
      {
        getAvailableByProduct: async () => ({ p1: 5, p2: 0 }),
      },
    );
    expect(r.products).toHaveLength(1);
    expect(r.products[0]?.id).toBe('p1');
  });

  it('attachAvailableStock defaults missing ids to 0', async () => {
    const products = await attachAvailableStock(
      's1',
      [
        {
          id: 'p1',
          storeId: 's1',
          name: 'X',
          description: null,
          pricePaisa: 1,
          category: null,
          available: null,
        },
      ],
      { getAvailableByProduct: async () => ({}) },
    );
    expect(products[0]?.available).toBe(0);
  });

  it('searchProducts uses typesense when env set and search succeeds', async () => {
    process.env['TYPESENSE_URL'] = 'http://typesense.test:8108';
    process.env['TYPESENSE_API_KEY'] = 'xyz';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        hits: [
          {
            document: {
              id: 'p1',
              storeId: 's1',
              name: 'Milk',
              description: '',
              pricePaisa: 100,
              category: 'dairy',
            },
          },
        ],
        facet_counts: [
          {
            field_name: 'category',
            counts: [{ value: 'dairy', count: 3 }],
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await searchProducts('s1', { q: 'milk' });
    expect(r.backend).toBe('typesense');
    expect(r.products[0]?.name).toBe('Milk');
    expect(r.categories).toEqual([{ value: 'dairy', count: 3 }]);
    expect(fetchMock).toHaveBeenCalled();
    vi.unstubAllGlobals();
    delete process.env['TYPESENSE_URL'];
  });

  it('searchProducts skips typesense when typesense_search flag off', async () => {
    process.env['TYPESENSE_URL'] = 'http://typesense.test:8108';
    process.env['TYPESENSE_API_KEY'] = 'xyz';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: 's1',
        name: 'Milk',
        description: null,
        pricePaisa: 100,
        category: 'dairy',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as never);
    const r = await searchProducts(
      's1',
      { q: 'milk' },
      { isFeatureEnabled: async (k) => k !== 'typesense_search' },
    );
    expect(r.backend).toBe('postgres');
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    delete process.env['TYPESENSE_URL'];
  });

  it('searchProducts uses typesense for empty q (wildcard) when configured', async () => {
    process.env['TYPESENSE_URL'] = 'http://typesense.test:8108';
    process.env['TYPESENSE_API_KEY'] = 'xyz';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        hits: [
          {
            document: {
              id: 'p1',
              storeId: 's1',
              name: 'Milk',
              description: '',
              pricePaisa: 100,
              category: 'dairy',
            },
          },
        ],
        facet_counts: [
          { field_name: 'category', counts: [{ value: 'dairy', count: 1 }] },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await searchProducts('s1', {});
    expect(r.backend).toBe('typesense');
    expect(r.products).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/[?&]q=\*/);
    vi.unstubAllGlobals();
    delete process.env['TYPESENSE_URL'];
  });

describe('typesense circuit breaker', () => {
  beforeEach(() => {
    resetBreakerForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    process.env['TYPESENSE_URL'] = 'http://typesense:8108';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete process.env['TYPESENSE_URL'];
    delete process.env['TYPESENSE_API_KEY'];
  });

  it('opens after 10 failures and fast-fails without calling fetch', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('conn refused');
    });
    vi.stubGlobal('fetch', fetchMock);
    const cfg = getTypesenseConfig()!;
    for (let i = 0; i < 10; i += 1) {
      await expect(searchTypesenseProducts('s1', {}, cfg)).resolves.toBeNull();
    }
    expect(getBreakerState()).toBe('OPEN');
    const callsAfterOpen = fetchMock.mock.calls.length;
    await expect(searchTypesenseProducts('s1', {}, cfg)).resolves.toBeNull();
    expect(fetchMock.mock.calls.length).toBe(callsAfterOpen);
  });

  it('half-open trial recovers to CLOSED after reset window', async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      if (calls <= 11) throw new Error('conn refused');
      return new Response(JSON.stringify({ hits: [], facet_counts: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const cfg = getTypesenseConfig()!;
    for (let i = 0; i < 10; i += 1) {
      await expect(searchTypesenseProducts('s1', {}, cfg)).resolves.toBeNull();
    }
    expect(getBreakerState()).toBe('OPEN');
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 16_000);
    const trial = searchTypesenseProducts('s1', {}, cfg);
    await vi.advanceTimersByTimeAsync(0);
    await expect(trial).resolves.toBeNull(); // 11th call: fetch fails again -> back to OPEN
    expect(getBreakerState()).toBe('OPEN');
    vi.setSystemTime(Date.now() + 16_000);
    const trial2 = searchTypesenseProducts('s1', {}, cfg);
    await vi.advanceTimersByTimeAsync(0);
    await expect(trial2).resolves.toMatchObject({ products: [] });
    expect(getBreakerState()).toBe('CLOSED');
  });
});

describe('hybrid RRF search', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    delete process.env['TYPESENSE_URL'];
    delete process.env['TYPESENSE_API_KEY'];
    delete process.env['OLLAMA_URL'];
    delete process.env['LLM_ENABLED'];
  });

  const storeFilter = (storeId: string) => `storeId:=${storeId}`;

  function tsHit(id: string, name: string, category = 'dairy') {
    return {
      document: {
        id,
        storeId: 's1',
        name,
        description: '',
        pricePaisa: 100,
        category,
      },
    };
  }

  it('fuses BM25 + vector rankings via RRF when hybrid flag and Ollama are on', async () => {
    process.env['TYPESENSE_URL'] = 'http://typesense.test:8108';
    process.env['TYPESENSE_API_KEY'] = 'xyz';
    process.env['OLLAMA_URL'] = 'http://ollama.test:11434';
    process.env['LLM_ENABLED'] = '1';
    const seen = new Set<string>();
    const fetchMock = vi.fn(async (url: string) => {
      seen.add(String(url));
      // Ollama embeddings request
      if (String(url).includes('/api/embeddings')) {
        return {
          ok: true,
          json: async () => ({ embedding: [0.1, 0.2, 0.3] }),
        };
      }
      // Typesense searches carry query_by (BM25) or vector_query (ANN)
      const isVector = String(url).includes('vector_query');
      if (!isVector && String(url).includes('/documents/search')) {
        return {
          ok: true,
          json: async () => ({
            hits: [tsHit('lex1', 'Milk', 'dairy'), tsHit('lex2', 'Milk Bar', 'dairy')],
            facet_counts: [],
          }),
        };
      }
      if (isVector) {
        return {
          ok: true,
          json: async () => ({
            hits: [
              tsHit('vecOnly1', 'Organic Milk', 'dairy'),
              tsHit('lex1', 'Milk', 'dairy'),
            ],
            facet_counts: [],
          }),
        };
      }
      // fetch-by-ids: return docs for requested ids
      const m = String(url).match(/id:=\[([^\]]+)\]/);
      const ids = m?.[1]?.split(',') ?? [];
      const all = new Map(
        [tsHit('lex1', 'Milk', 'dairy'), tsHit('lex2', 'Milk Bar', 'dairy'), tsHit('vecOnly1', 'Organic Milk', 'dairy')]
          .map((h) => [h.document.id, h.document] as const),
      );
      return {
        ok: true,
        json: async () => ({ hits: ids.filter((id) => all.has(id)).map((id) => ({ document: all.get(id) })), facet_counts: [] }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await searchProducts('s1', { q: 'milk' }, {
      isFeatureEnabled: async (k) => k === 'typesense_search' || k === 'hybrid_search',
    });
    // lex1 in both engines ranks above single-engine hits
    const names = r.products.map((p) => p.id);
    expect(names[0]).toBe('lex1');
    expect(r.backend).toBe('typesense');
    expect(seen.size).toBeGreaterThanOrEqual(4); // embeddings + bm25 + vector + by-ids
  });

  it('degrades to BM25-only when Ollama refuses (embedding returns null)', async () => {
    process.env['TYPESENSE_URL'] = 'http://typesense.test:8108';
    process.env['TYPESENSE_API_KEY'] = 'xyz';
    process.env['OLLAMA_URL'] = 'http://ollama.test:11434';
    process.env['LLM_ENABLED'] = '1';
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('/api/embeddings')) {
        return { ok: false, json: async () => ({}) };
      }
      return {
        ok: true,
        json: async () => ({
          hits: [tsHit('lex1', 'Milk', 'dairy')],
          facet_counts: [],
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await searchProducts('s1', { q: 'milk' }, {
      isFeatureEnabled: async (k) => k === 'typesense_search' || k === 'hybrid_search',
    });
    expect(r.products.map((p) => p.id)).toEqual(['lex1']);
    expect(r.backend).toBe('typesense');
  });

  it('skips hybrid entirely when hybrid_search flag is off', async () => {
    process.env['TYPESENSE_URL'] = 'http://typesense.test:8108';
    process.env['TYPESENSE_API_KEY'] = 'xyz';
    process.env['OLLAMA_URL'] = 'http://ollama.test:11434';
    process.env['LLM_ENABLED'] = '1';
    const fetchMock = vi.fn(async (_url: string | URL | Request) => ({
      ok: true,
      json: async () => ({
        hits: [tsHit('lex1', 'Milk', 'dairy')],
        facet_counts: [],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await searchProducts('s1', { q: 'milk' }, {
      isFeatureEnabled: async (k) => k === 'typesense_search',
    });
    // plain BM25 search + (stock attach hits the Postgres mock, not fetch)
    const urls = fetchMock.mock.calls.map((c) => String(c[0] as string));
    expect(urls.some((u) => u.includes('/api/embeddings'))).toBe(false);
    expect(r.products.map((p) => p.id)).toEqual(['lex1']);
  });
});
});
