import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isUuid } from './service.js';
import { parseProductWriteBody } from './routes.js';
import { getBreakerState, getTypesenseConfig, resetBreakerForTests, searchTypesenseProducts, searchTypesenseGlobal } from './typesense.js';

vi.mock('@faltu/db', () => {
  const store = { findMany: vi.fn(), findUnique: vi.fn() };
  const product = { findMany: vi.fn(), findUnique: vi.fn() };
  return { prisma: { store, product } };
});

import { prisma } from '@faltu/db';
import {
  assertRestaurantProductsSellable,
  listStores,
  getStore,
  searchProducts,
  searchGlobal,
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

  it('keeps pending restaurants closed even when city hours are open', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([
      {
        id: 'pending-restaurant',
        name: 'Pending Kitchen',
        location: 'Gurgaon',
        cuisine: 'Biryani',
        imageUrl: null,
        isOpen: true,
        intakeMode: 'OPEN',
        approvedAt: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
    ] as never);
    const rows = await listStores({}, {
      getStoreFulfillment: async () => ({
        etaMinutes: 10,
        openNow: true,
        openLocal: '07:00',
        closeLocal: '23:30',
        timezone: 'Asia/Kolkata',
        deliveryFeePaisa: 2900,
        freeDeliveryAbovePaisa: 19900,
      }),
    });
    expect(rows[0]?.approvedAt).toBeNull();
    expect(rows[0]?.openNow).toBe(false);
    expect(prisma.store.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          isOpen: true,
          intakeMode: true,
          approvedAt: true,
        }),
      }),
    );
  });

  it('keeps an approved restaurant open only when partner intake accepts orders', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([
      {
        id: 'approved-restaurant',
        name: 'Approved Kitchen',
        location: 'Gurgaon',
        cuisine: 'Pizza',
        imageUrl: null,
        isOpen: false,
        intakeMode: 'CLOSED',
        approvedAt: new Date('2026-01-01'),
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
    ] as never);
    const rows = await listStores({}, {
      getStoreFulfillment: async () => ({
        etaMinutes: 10,
        openNow: true,
        openLocal: '07:00',
        closeLocal: '23:30',
        timezone: 'Asia/Kolkata',
        deliveryFeePaisa: 2900,
        freeDeliveryAbovePaisa: 19900,
      }),
    });
    expect(rows[0]?.approvedAt).toContain('2026');
    expect(rows[0]?.openNow).toBe(false);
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

  it('Mode F: searchProducts never returns an unlisted product', async () => {
    // A restaurant rejects an order as IOOS → that item stops being listed.
    delete process.env['TYPESENSE_URL'];
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);
    await searchProducts('s1', {});
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ storeId: 's1', listed: true }),
      }),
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

  it('getStore embeds fulfillment from the city-anchor hook', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'S',
      location: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const s = await getStore('22222222-2222-4222-8222-222222222222', {
      getStoreFulfillment: async () => ({
        etaMinutes: 10,
        openNow: true,
        openLocal: '07:00',
        closeLocal: '23:30',
        timezone: 'Asia/Kolkata',
        deliveryFeePaisa: 2900,
        freeDeliveryAbovePaisa: 19900,
      }),
    });
    expect(s?.etaMinutes).toBe(10);
    expect(s?.openNow).toBe(true);
    expect(s?.openLocal).toBe('07:00');
    expect(s?.deliveryFeePaisa).toBe(2900);
    expect(s?.freeDeliveryAbovePaisa).toBe(19900);
  });

  it('store without a city anchor returns null fulfillment, never a promise', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({
      id: '99999999-9999-4999-8999-999999999999',
      name: 'No city',
      location: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const s = await getStore('99999999-9999-4999-8999-999999999999', {
      getStoreFulfillment: async () => null,
    });
    expect(s?.etaMinutes).toBeNull();
    expect(s?.openNow).toBeNull();
    expect(s?.deliveryFeePaisa).toBeNull();
  });

  it('getStoreFulfillment throwing must not blank the store', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'S',
      location: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const s = await getStore('22222222-2222-4222-8222-222222222222', {
      getStoreFulfillment: async () => {
        throw new Error('config kv down');
      },
    });
    expect(s?.name).toBe('S');
    expect(s?.etaMinutes).toBeNull();
    expect(s?.openNow).toBeNull();
  });

  it('listStores carries fulfillment for every row', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([
      {
        id: 'a1',
        name: 'A',
        location: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
      {
        id: 'a2',
        name: 'B',
        location: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
    ] as never);
    const rows = await listStores(
      {},
      {
        getStoreFulfillment: async (id) =>
          id === 'a1'
            ? {
                etaMinutes: 12,
                openNow: false,
                openLocal: '07:00',
                closeLocal: '23:00',
                timezone: 'Asia/Kolkata',
                deliveryFeePaisa: 3500,
                freeDeliveryAbovePaisa: 24900,
              }
            : null,
      },
    );
    expect(rows[0]?.etaMinutes).toBe(12);
    expect(rows[0]?.openNow).toBe(false);
    expect(rows[1]?.etaMinutes).toBeNull();
    expect(rows[1]?.deliveryFeePaisa).toBeNull();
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

  it('listStoreProducts round-trips the 86 flag so hidden dishes can be restored', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: 's1',
        name: 'Milk',
        description: null,
        pricePaisa: 100,
        category: 'dairy',
        listed: false,
      },
    ] as never);
    const [hidden] = await listStoreProducts('s1', { includeUnlisted: true });
    expect(hidden?.listed).toBe(false);
    expect(vi.mocked(prisma.product.findMany).mock.calls.at(-1)?.[0]?.select?.listed).toBe(true);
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

  it('Mode Q: dark-store list drops available=0 without inStock flag', async () => {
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
      {},
      {
        isMenuStore: async () => false,
        getAvailableByProduct: async () => ({ p1: 5, p2: 0 }),
      },
    );
    expect(r.products).toHaveLength(1);
    expect(r.products[0]?.id).toBe('p1');
  });

  it('Mode F: menu store keeps zero-stock products (no StockSlot rows)', async () => {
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
      {},
      {
        isMenuStore: async () => true,
        getAvailableByProduct: async () => ({ p1: 0, p2: 0 }),
      },
    );
    expect(r.products).toHaveLength(2);
  });

  it('missing isMenuStore seam does not guess — keeps both products', async () => {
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
      {},
      {
        getAvailableByProduct: async () => ({ p1: 0, p2: 0 }),
      },
    );
    expect(r.products).toHaveLength(2);
  });

  it('getProductById still returns a sold-out dark-store row', async () => {
    vi.mocked(prisma.product.findUnique).mockResolvedValue({
      id: 'p1',
      storeId: 's1',
      name: 'Milk',
      description: null,
      pricePaisa: 100,
      category: 'dairy',
    } as never);
    const p = await getProductById('p1', {
      isMenuStore: async () => false,
      getAvailableByProduct: async () => ({ p1: 0 }),
    });
    expect(p).not.toBeNull();
    expect(p?.available).toBe(0);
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

  it('searchProducts forwards brand filter to Postgres', async () => {
    delete process.env['TYPESENSE_URL'];
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);
    await searchProducts('s1', { brand: 'Amul' });
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          brand: { equals: 'Amul', mode: 'insensitive' },
        }),
      }),
    );
  });
});

describe('searchGlobal', () => {
  const storeRows = [
    {
      id: '62000000-0000-4000-8000-000000000001',
      name: 'Amul Milk Point',
      location: 'Gurgaon',
      cuisine: null,
      imageUrl: null,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-02'),
    },
    {
      id: '62000000-0000-4000-8000-000000000002',
      name: 'Spice Route',
      location: 'Gurgaon',
      cuisine: 'Biryani',
      imageUrl: null,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-02'),
    },
  ];
  const milkRows = [
    {
      id: 'p2',
      storeId: storeRows[0]!.id,
      name: 'Milk',
      description: null,
      pricePaisa: 4500,
      category: 'Dairy',
    },
    {
      id: 'p1',
      storeId: storeRows[0]!.id,
      name: 'Toned Milk 500ml',
      description: null,
      pricePaisa: 5000,
      category: 'Dairy',
    },
    {
      id: 'p3',
      storeId: storeRows[1]!.id,
      name: 'Milk Badam',
      description: null,
      pricePaisa: 6000,
      category: 'Beverages',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env['TYPESENSE_URL'];
    delete process.env['TYPESENSE_API_KEY'];
    vi.mocked(prisma.store.findMany).mockResolvedValue(storeRows as never);
  });

  it('relevance rank exact → prefix → token; exact total; q-scoped store hits', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue(milkRows as never);
    const r = await searchGlobal({ q: 'milk', mode: 'grocery' });
    expect(r.backend).toBe('postgres');
    expect(r.total).toBe(3);
    expect(r.products.map((p) => p.id)).toEqual(['p2', 'p3', 'p1']);
    expect(r.stores).toHaveLength(1);
    expect(r.stores[0]?.name).toBe('Amul Milk Point');
    expect(r.categories).toEqual([
      { value: 'Beverages', count: 1 },
      { value: 'Dairy', count: 2 },
    ]);
  });

  it('pagination slices after rank; total stays full', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue(milkRows as never);
    const r = await searchGlobal({ q: 'milk', limit: 1, offset: 1 });
    expect(r.total).toBe(3);
    expect(r.products.map((p) => p.id)).toEqual(['p3']);
  });

  it('demotes out-of-stock matches on relevance tie', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: storeRows[0]!.id,
        name: 'Milk A',
        description: null,
        pricePaisa: 100,
        category: null,
      },
      {
        id: 'p2',
        storeId: storeRows[0]!.id,
        name: 'Milk B',
        description: null,
        pricePaisa: 100,
        category: null,
      },
    ] as never);
    const r = await searchGlobal(
      { q: 'milk' },
      { getAvailableByProduct: async () => ({ p1: 0, p2: 3 }) },
    );
    expect(r.products.map((p) => p.id)).toEqual(['p2', 'p1']);
  });

  it('scopes the product query to the mode store pool', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);
    await searchGlobal({ q: 'x', mode: 'food' });
    expect(prisma.store.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { cuisine: { not: null } } }),
    );
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          storeId: { in: [storeRows[0]!.id, storeRows[1]!.id] },
        }),
      }),
    );
  });

  it('inStock drops known-zero stock lines', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: 'p1',
        storeId: storeRows[0]!.id,
        name: 'Milk',
        description: null,
        pricePaisa: 100,
        category: null,
      },
      {
        id: 'p2',
        storeId: storeRows[0]!.id,
        name: 'Curd',
        description: null,
        pricePaisa: 100,
        category: null,
      },
    ] as never);
    const r = await searchGlobal(
      { inStock: true },
      { getAvailableByProduct: async () => ({ p1: 2, p2: 0 }) },
    );
    expect(r.total).toBe(1);
    expect(r.products[0]?.id).toBe('p1');
  });

  it('empty mode pool returns empty result without product query', async () => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([] as never);
    const r = await searchGlobal({ q: 'milk' });
    expect(r).toMatchObject({ total: 0, products: [], stores: [], categories: [] });
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });
});

describe('searchTypesenseGlobal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds storeId list filter, maps found + facets + storeId docs', async () => {
    const fetchMock = vi.fn(
      async (_url: string) =>
        new Response(
          JSON.stringify({
            hits: [
              { document: { id: 'p1', storeId: 's1', name: 'Milk', pricePaisa: 4500 } },
            ],
            facet_counts: [
              { field_name: 'category', counts: [{ value: 'Dairy', count: 7 }] },
            ],
            found: 42,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = await searchTypesenseGlobal(
      ['s1', 's2'],
      { q: 'milk', limit: 20, offset: 0 },
      { url: 'http://typesense:8108', apiKey: 'k' },
    );
    expect(r).toMatchObject({ total: 42 });
    expect(r?.products[0]).toMatchObject({ storeId: 's1', name: 'Milk' });
    expect(r?.categories).toEqual([{ value: 'Dairy', count: 7 }]);
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('filter_by=storeId%3A%3D%5Bs1%2Cs2%5D');
    expect(url).toContain('page=1');
  });

  it('empty store pool short-circuits without fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const r = await searchTypesenseGlobal(
      [],
      { q: 'milk', limit: 20, offset: 0 },
      { url: 'http://typesense:8108', apiKey: 'k' },
    );
    expect(r).toEqual({ products: [], categories: [], total: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
});

describe('parseProductWriteBody', () => {
  it('create requires name + pricePaisa (integer paisa)', () => {
    expect(() => parseProductWriteBody({ pricePaisa: 100 }, { requireName: true })).toThrow(/name and pricePaisa/);
    expect(() => parseProductWriteBody({ name: 'Milk' }, { requireName: true })).toThrow(/name and pricePaisa/);
    expect(() => parseProductWriteBody({ name: 'Milk', pricePaisa: 19.5 }, { requireName: true })).toThrow(/pricePaisa/);
    expect(() => parseProductWriteBody({ name: 'Milk', pricePaisa: 0 }, { requireName: true })).toThrow(/pricePaisa/);
    const out = parseProductWriteBody({ name: '  Milk 1L ', pricePaisa: 1990, mrpPaisa: 2200 }, { requireName: true });
    expect(out).toEqual({ name: 'Milk 1L', pricePaisa: 1990, mrpPaisa: 2200 });
  });

  it('patch picks only known keys and validates scalars', () => {
    const out = parseProductWriteBody(
      { description: 'fresh', veg: false, images: ['a.jpg'], evil: 'DROP TABLE' },
      { requireName: false },
    );
    expect(out).toEqual({ description: 'fresh', veg: false, images: ['a.jpg'] });
    expect(() => parseProductWriteBody({ pricePaisa: '99' }, { requireName: false })).toThrow(/pricePaisa/);
    expect(() => parseProductWriteBody({ images: 'a.jpg' }, { requireName: false })).toThrow(/images/);
    expect(() => parseProductWriteBody('Milk', { requireName: false })).toThrow(/JSON body/);
  });

  it('allows explicit nulls for optional fields', () => {
    const out = parseProductWriteBody({ description: null, mrpPaisa: null, category: null }, { requireName: false });
    expect(out).toEqual({ description: null, mrpPaisa: null, category: null });
  });

  it('Phase 3 dish detail: nutrition/GST/spice/meat/serving with Zomato guards', () => {
    const out = parseProductWriteBody(
      { nutritionalInfo: { calories: 420, protein: 12 }, gstRate: 5, spiceLevel: 'hot', meatType: 'chicken', servingInfo: 'serves 2' },
      { requireName: false },
    );
    expect(out).toEqual({
      nutritionalInfo: { calories: 420, protein: 12 },
      gstRate: 5,
      spiceLevel: 'hot',
      meatType: 'chicken',
      servingInfo: 'serves 2',
    });
    expect(() => parseProductWriteBody({ gstRate: 5.5 }, { requireName: false })).toThrow(/gstRate/);
    expect(() => parseProductWriteBody({ gstRate: 101 }, { requireName: false })).toThrow(/gstRate/);
    expect(() => parseProductWriteBody({ spiceLevel: 'inferno' }, { requireName: false })).toThrow(/spiceLevel/);
    expect(() => parseProductWriteBody({ meatType: 'beef' }, { requireName: false })).toThrow(/meatType/);
    expect(() => parseProductWriteBody({ nutritionalInfo: '420 kcal' }, { requireName: false })).toThrow(/nutritionalInfo/);
    expect(() => parseProductWriteBody({ servingInfo: 2 }, { requireName: false })).toThrow(/servingInfo/);
  });
});

describe('restaurant sellability during scheduled reopening', () => {
  const now = new Date('2026-12-17T05:00:00Z');
  const restaurant = {
    id: 'kitchen', cuisine: 'Bihari', isOpen: false, approvedAt: now,
    intakeMode: 'SCHEDULED', intakeResumeAt: now,
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.mocked(prisma.product.findMany).mockResolvedValue([{ id: 'item', listed: true }] as never);
  });
  afterEach(() => { vi.useRealTimers(); });

  it.each([0, 1])('reflects scheduled intake in lists and search at offset %i ms', async (offset) => {
    vi.mocked(prisma.store.findMany).mockResolvedValue([{
      ...restaurant, name: 'Kitchen', createdAt: now, updatedAt: now, intakeResumeAt: new Date(now.getTime() + offset),
    }] as never);
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);
    const deps = { getStoreFulfillment: async () => ({
      openNow: true, etaMinutes: null, timezone: null, openLocal: null, closeLocal: null,
      deliveryFeePaisa: null, freeDeliveryAbovePaisa: null,
    }) };
    const rows = await listStores({}, deps);
    const search = await searchGlobal({ q: 'Kitchen', mode: 'food' }, deps);
    for (const store of [rows[0], search.stores[0]]) {
      expect(store?.openNow).toBe(offset === 0);
    }
    expect(prisma.store.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ intakeResumeAt: true }),
    }));
  });

  it.each([0, -1])('allows an approved kitchen due at or before now (%i ms)', async (offset) => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({
      ...restaurant, intakeResumeAt: new Date(now.getTime() + offset),
    } as never);
    await expect(assertRestaurantProductsSellable('kitchen', ['item'])).resolves.toBeUndefined();
    expect(prisma.store.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ intakeResumeAt: true }),
    }));
  });

  it.each([
    { intakeResumeAt: new Date(now.getTime() + 1), isOpen: true },
    { intakeResumeAt: null }, { approvedAt: null }, { intakeMode: 'PAUSED', isOpen: true },
    { intakeMode: 'OPEN', isOpen: false },
  ])('rejects unavailable intake with a business error %j', async (overrides) => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ ...restaurant, ...overrides } as never);
    await expect(assertRestaurantProductsSellable('kitchen', ['item'])).rejects.toMatchObject({
      statusCode: 409, details: { code: 'STORE_NOT_ACCEPTING' },
    });
  });

  it('still rejects an unlisted item after reopening', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue(restaurant as never);
    vi.mocked(prisma.product.findMany).mockResolvedValue([{ id: 'item', listed: false }] as never);
    await expect(assertRestaurantProductsSellable('kitchen', ['item'])).rejects.toMatchObject({
      statusCode: 409, details: { code: 'PRODUCT_NOT_AVAILABLE' },
    });
  });

  it('does not apply restaurant approval rules to grocery', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ ...restaurant, cuisine: null, approvedAt: null } as never);
    await expect(assertRestaurantProductsSellable('grocery', ['item'])).resolves.toBeUndefined();
  });
});
