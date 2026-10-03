import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isUuid } from './service.js';
import { getBreakerState, getTypesenseConfig, resetBreakerForTests, searchTypesenseProducts } from './typesense.js';

vi.mock('@faltu/db', () => {
  const store = { findMany: vi.fn(), findUnique: vi.fn() };
  const product = { findMany: vi.fn(), findUnique: vi.fn() };
  return { prisma: { store, product } };
});

import { prisma } from '@faltu/db';
import {
  listStores,
  getStore,
  searchProducts,
  listStoreProducts,
  attachAvailableStock,
  getProductById,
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

  it('listStores carries cuisine + imageUrl (restaurant provenance)', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([
      {
        id: '61000000-0000-4000-8000-000000000001',
        name: 'Spice Route Biryani',
        location: 'Gurgaon',
        cuisine: 'Biryani',
        imageUrl: '/images/61000000-0000-4000-8000-000000000001',
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Faltu Demo Store',
        location: 'Gurgaon',
        cuisine: null,
        imageUrl: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
    ] as never);
    const rows = await listStores();
    expect(rows[0]).toMatchObject({
      cuisine: 'Biryani',
      imageUrl: '/images/61000000-0000-4000-8000-000000000001',
    });
    // null cuisine = grocery store (discriminator for food home + cart kind)
    expect(rows[1]).toMatchObject({ cuisine: null, imageUrl: null });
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

describe('PDP catalog fields', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env['TYPESENSE_URL'];
    delete process.env['TYPESENSE_API_KEY'];
  });

  it('searchProducts maps brand/pack/unit/mrp/images/variant fields', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: 's1',
        name: 'Amul Butter 100g',
        description: null,
        pricePaisa: 4500,
        category: 'Dairy',
        imageUrl: '/images/p1',
        brand: 'Amul',
        packSize: '100 g',
        unit: 'g',
        mrpPaisa: 5000,
        images: ['/images/p1a', '/images/p1b'],
        variantGroupId: 'vg-amul-butter',
        variantLabel: '100 g',
      },
    ] as never);
    const { products } = await searchProducts('s1', {});
    expect(products[0]).toMatchObject({
      brand: 'Amul',
      packSize: '100 g',
      unit: 'g',
      mrpPaisa: 5000,
      images: ['/images/p1a', '/images/p1b'],
      variantGroupId: 'vg-amul-butter',
      variantLabel: '100 g',
    });
  });

  it('searchProducts variantGroupId filters the where clause', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);
    await searchProducts('s1', { variantGroupId: 'vg-amul-butter' });
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ variantGroupId: 'vg-amul-butter' }),
      }),
    );
  });

  it('getProductById returns the mapped row with stock attached', async () => {
    vi.mocked(prisma.product.findUnique).mockResolvedValue({
      id: 'p1',
      storeId: 's1',
      name: 'Amul Butter 200g',
      description: null,
      pricePaisa: 8800,
      category: 'Dairy',
      imageUrl: '/images/p1',
      brand: 'Amul',
      packSize: '200 g',
      unit: 'g',
      mrpPaisa: 9500,
      images: [],
      variantGroupId: 'vg-amul-butter',
      variantLabel: '200 g',
    } as never);
    const p = await getProductById('p1');
    expect(prisma.product.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p1' } }),
    );
    expect(p).toMatchObject({
      id: 'p1',
      brand: 'Amul',
      packSize: '200 g',
      mrpPaisa: 9500,
      variantGroupId: 'vg-amul-butter',
      variantLabel: '200 g',
      available: null,
    });
  });

  it('getProductById null when the id is unknown/deleted', async () => {
    vi.mocked(prisma.product.findUnique).mockResolvedValue(null as never);
    await expect(getProductById('not-there')).resolves.toBeNull();
  });
});

});
