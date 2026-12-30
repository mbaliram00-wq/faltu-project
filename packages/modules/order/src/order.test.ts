import { createHash } from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { rankCandidates, memPairStatsKv, dietaryRerank, vegFit, llmRankReorder } from './acceptance.js';
import { createOrderSchema, updateStatusSchema, requestReturnSchema } from './validators.js';
import { AppError } from '@faltu/utils/error';

vi.mock('@faltu/db', () => {
  const order = {
    create: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const orderEvent = { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() };
  const orderItem = { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() };
  const product = { findFirst: vi.fn(), findMany: vi.fn() };
  // Active server-catalogued add-ons only; unknown modifiers are rejected.
  const addon = { findMany: vi.fn().mockResolvedValue([]) };
  const store = { findUnique: vi.fn().mockResolvedValue({ isOpen: true, intakeMode: 'OPEN' }) };
  const picklist = { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() };
  const deliveryProof = { findUnique: vi.fn() };
  const returnRequest = { findUnique: vi.fn() };
  type MockAddItemsMutationRow = {
    id: string;
    orderId: string;
    buyerId: string;
    key: string;
    state: string;
    [field: string]: unknown;
  };
  const mutationRows = new Map<string, MockAddItemsMutationRow>();
  let nextMutationId = 0;
  const orderMutationIdempotency = {
    findUnique: vi.fn(async (args: { where: { id?: string; orderId_buyerId_key?: { orderId: string; buyerId: string; key: string } } }) => {
      if (args.where.id) {
        return [...mutationRows.values()].find((row) => row.id === args.where.id) ?? null;
      }
      const composite = args.where.orderId_buyerId_key;
      return composite ? mutationRows.get(`${composite.orderId}:${composite.buyerId}:${composite.key}`) ?? null : null;
    }),
    findFirst: vi.fn(async (args: { where?: { orderId?: string; state?: { notIn?: string[] } } }) => {
      return [...mutationRows.values()].find((row) =>
        (!args.where?.orderId || row.orderId === args.where.orderId) &&
        (!args.where?.state?.notIn || !args.where.state.notIn.includes(String(row.state))),
      ) ?? null;
    }),
    create: vi.fn(async (args: { data: Record<string, unknown> }) => {
      // Keep the fields used by the fake Prisma unique key explicitly typed.
      // A generic Record<string, unknown> spread does not preserve those keys
      // under the strict TypeScript compiler used by the workspace.
      const row: MockAddItemsMutationRow = {
        ...args.data,
        id: `order-mutation-${++nextMutationId}`,
        orderId: String(args.data.orderId),
        buyerId: String(args.data.buyerId),
        key: String(args.data.key),
        state: String(args.data.state ?? 'PREPARED'),
      };
      const composite = `${row.orderId}:${row.buyerId}:${row.key}`;
      mutationRows.set(composite, row);
      return row;
    }),
    update: vi.fn(async (args: { where: { id: string }; data: Record<string, unknown> }) => {
      const entry = [...mutationRows.entries()].find(([, row]) => row.id === args.where.id);
      if (!entry) throw new Error('mutation row missing');
      const row = { ...entry[1], ...args.data } as MockAddItemsMutationRow;
      mutationRows.set(entry[0], row);
      return row;
    }),
    updateMany: vi.fn(async (args: { where: { id: string; state?: string }; data: Record<string, unknown> }) => {
      const entry = [...mutationRows.entries()].find(([, row]) => row.id === args.where.id);
      if (!entry || (args.where.state && entry[1].state !== args.where.state)) return { count: 0 };
      mutationRows.set(entry[0], { ...entry[1], ...args.data } as MockAddItemsMutationRow);
      return { count: 1 };
    }),
  };
  let activeOrderMutationLease: {
    orderId: string;
    leaseToken: string | null;
    leaseUntil: Date | null;
  } | null = null;
  const orderCreationIdempotency = {
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const orderMutationLease = {
    upsert: vi.fn(async (args: { where: { orderId: string } }) => {
      if (activeOrderMutationLease?.orderId !== args.where.orderId) {
        activeOrderMutationLease = {
          orderId: args.where.orderId,
          leaseToken: null,
          leaseUntil: null,
        };
      }
      return activeOrderMutationLease;
    }),
    updateMany: vi.fn(async (args: {
      where: {
        orderId: string;
        leaseToken?: string;
        OR?: ({ leaseUntil: null } | { leaseUntil: { lte: Date } })[];
        leaseUntil?: { gt: Date };
      };
      data: { leaseToken?: string | null; leaseUntil?: Date | null };
    }) => {
      const lease = activeOrderMutationLease;
      if (!lease || lease.orderId !== args.where.orderId) return { count: 0 };

      // Acquire: a null or expired lease may be claimed once.
      if (args.where.OR && args.data.leaseToken) {
        const cutoff = args.where.OR.find(
          (entry): entry is { leaseUntil: { lte: Date } } => 'leaseUntil' in entry && entry.leaseUntil !== null,
        )?.leaseUntil.lte;
        const available = lease.leaseUntil === null || (cutoff !== undefined && lease.leaseUntil <= cutoff);
        if (!available) return { count: 0 };
        lease.leaseToken = args.data.leaseToken;
        lease.leaseUntil = args.data.leaseUntil ?? null;
        return { count: 1 };
      }

      // Renew: only the current, still-live owner can extend the lease.
      if (args.where.leaseToken && args.data.leaseUntil && args.where.leaseUntil?.gt) {
        if (
          lease.leaseToken !== args.where.leaseToken ||
          !lease.leaseUntil ||
          lease.leaseUntil <= args.where.leaseUntil.gt
        ) return { count: 0 };
        lease.leaseUntil = args.data.leaseUntil;
        return { count: 1 };
      }

      // Release: a stale worker cannot clear a replacement owner's lease.
      if (args.where.leaseToken && args.data.leaseToken === null) {
        if (lease.leaseToken !== args.where.leaseToken) return { count: 0 };
        lease.leaseToken = null;
        lease.leaseUntil = null;
        return { count: 1 };
      }
      return { count: 0 };
    }),
  };
  // The Prisma mock stores saga rows and a lease in closure state. Spy resets do
  // not clear captured data, so reset it between tests to prevent one test's
  // unfinished mutation/lease from poisoning unrelated lifecycle scenarios.
  const resetOrderMutationTestState = () => {
    mutationRows.clear();
    activeOrderMutationLease = null;
    nextMutationId = 0;
  };
  const tx = {
    order,
    orderEvent,
    orderItem,
    deliveryProof,
    returnRequest,
    orderMutationIdempotency,
    orderMutationLease,
    orderCreationIdempotency,
    $queryRaw: vi.fn(async () => activeOrderMutationLease
      ? [{ leaseToken: activeOrderMutationLease.leaseToken, leaseUntil: activeOrderMutationLease.leaseUntil }]
      : []),
  };
  return {
    prisma: {
      product,
      store,
      order,
      orderEvent,
      orderItem,
      picklist,
      addon,
      deliveryProof,
      returnRequest,
      orderMutationIdempotency,
      orderMutationLease,
      orderCreationIdempotency,
      __resetOrderMutationTestState: resetOrderMutationTestState,
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  };
});

import { prisma } from '@faltu/db';
import { updateOrderStatus } from './repository.js';
import {
  createOrder,
  quoteOrderPricing,
  transitionOrder,
  reconcileCommittedStockEffects,
  advanceToPaymentConfirmed,
  applyDeliveryFee,
  normalizeTipPaisa,
  MAX_TIP_PAISA,
  addItemsToPaidOrder,
  ADD_ITEMS_WINDOW_MS,
  requestReturn,
  getOrder,
  listOrdersByStore,
  completeReturn,
  cancelOrder,
  advanceToSettled,
  settleOrder,
  getOrderTimeline,
  getOrderEta,
  updateDeliveryNote,
  rateOrder,
  getOrderRating,
  deleteOrderRating,
  updateOrderRating,
  addOrderTipExtra,
  updateOrderTipExtra,
  deleteOrderTipExtra,
  estimateEtaMinutes,
  orderPhase,
  RETURN_WINDOW_MS,
  substituteOrderItem,
  suggestSubstituteCandidates,
  SUBSTITUTE_PRICE_MULTIPLIER,
  merchantRejectOrder,
  requestMerchantCancel,
  decideMerchantCancel,
  expireUnacceptedOrders,
} from './service.js';
import { clearMemoryRatings, readStoreRating } from './rating.js';
import { clearMemoryNotes, readDeliveryNote } from './note.js';
import { resolveIdempotentOrder, computePickWrite } from './routes.js';

const resetOrderMutationTestState = (prisma as unknown as {
  __resetOrderMutationTestState: () => void;
}).__resetOrderMutationTestState;
beforeEach(() => {
  resetOrderMutationTestState();
});
describe('createOrderSchema', () => {
  it('accepts valid input', () => {
    const input = {
      buyerId: crypto.randomUUID(),
      storeId: crypto.randomUUID(),
      items: [{ productId: crypto.randomUUID(), quantity: 2 }],
    };
    const result = createOrderSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it('rejects empty items', () => {
    const input = { buyerId: crypto.randomUUID(), storeId: crypto.randomUUID(), items: [] };
    const result = createOrderSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects non-positive quantity', () => {
    const input = {
      buyerId: crypto.randomUUID(),
      storeId: crypto.randomUUID(),
      items: [{ productId: crypto.randomUUID(), quantity: 0 }],
    };
    const result = createOrderSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects missing storeId', () => {
    const input = { items: [{ productId: crypto.randomUUID(), quantity: 1 }] };
    const result = createOrderSchema.safeParse(input);
    expect(result.success).toBe(false);
  });
});

describe('updateStatusSchema', () => {
  it('accepts valid status', () => {
    const result = updateStatusSchema.safeParse({ status: 'DELIVERED' });
    expect(result.success).toBe(true);
  });

  it('rejects invalid status', () => {
    const result = updateStatusSchema.safeParse({ status: 'INVALID' });
    expect(result.success).toBe(false);
  });

  it('accepts an optional reason (failed-delivery code)', () => {
    const result = updateStatusSchema.safeParse({ status: 'FAILED_DELIVERY', reason: 'CUSTOMER_UNAVAILABLE' });
    expect(result.success).toBe(true);
  });

  it('rejects an empty or oversized reason', () => {
    expect(updateStatusSchema.safeParse({ status: 'FAILED_DELIVERY', reason: '   ' }).success).toBe(false);
    expect(updateStatusSchema.safeParse({ status: 'FAILED_DELIVERY', reason: 'x'.repeat(201) }).success).toBe(false);
  });
});

describe('applyDeliveryFee', () => {
  it('charges fee under threshold and waives at/above', () => {
    expect(applyDeliveryFee(4500, 2900, 19_900)).toEqual({
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 2900,
      totalPaisa: 7400,
    });
    expect(applyDeliveryFee(20_000, 2900, 19_900).appliedDeliveryFeePaisa).toBe(0);
    expect(applyDeliveryFee(100, 500, 0).appliedDeliveryFeePaisa).toBe(500);
  });
});

describe('normalizeTipPaisa', () => {
  it('accepts 0 and max', () => {
    expect(normalizeTipPaisa(undefined)).toBe(0);
    expect(normalizeTipPaisa(0)).toBe(0);
    expect(normalizeTipPaisa(MAX_TIP_PAISA)).toBe(MAX_TIP_PAISA);
  });

  it('rejects negative or over max', () => {
    expect(() => normalizeTipPaisa(-1)).toThrow();
    expect(() => normalizeTipPaisa(MAX_TIP_PAISA + 1)).toThrow();
    expect(() => normalizeTipPaisa(1.5)).toThrow();
  });
});

describe('createOrder (service)', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ isOpen: true, intakeMode: 'OPEN' } as never);
    clearMemoryNotes();
  });

  it('quotes server catalogue pricing without creating an order or reserving inventory', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.addon.findMany).mockResolvedValue([
      { name: 'Extra cheese', pricePaisa: 500 } as never,
    ]);
    const quote = await quoteOrderPricing({
      buyerId,
      storeId,
      items: [{
        productId,
        quantity: 2,
        customizations: [{ name: 'Extra cheese', value: '', pricePaisa: 1 }],
      }],
      deliveryFeePaisa: 300,
      tipPaisa: 100,
      discountPaisa: 200,
    });

    expect(quote).toMatchObject({
      subtotalPaisa: 10_000,
      appliedDeliveryFeePaisa: 300,
      tipPaisa: 100,
      discountPaisa: 200,
      totalPaisa: 10_200,
      items: [{
        productId,
        quantity: 2,
        unitPricePaisa: 5_000,
        customizations: [{ name: 'Extra cheese', value: '', pricePaisa: 500 }],
      }],
    });
    expect(quote.pricingFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('rejects unlisted add-ons rather than silently making them free', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.addon.findMany).mockResolvedValue([]);
    await expect(quoteOrderPricing({
      buyerId,
      storeId,
      items: [{
        productId,
        quantity: 1,
        customizations: [{ name: 'Extra cheese', value: 'yes', pricePaisa: 0 }],
      }],
    })).rejects.toMatchObject({
      statusCode: 400,
      details: { code: 'ADDON_NOT_AVAILABLE', productId, name: 'Extra cheese' },
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('fails closed on duplicate active add-on names rather than picking a random price', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.addon.findMany).mockResolvedValue([
      { name: 'Extra cheese', pricePaisa: 500 },
      { name: 'Extra cheese', pricePaisa: 1500 },
    ] as never);
    await expect(quoteOrderPricing({
      buyerId,
      storeId,
      items: [{ productId, quantity: 1, customizations: [{ name: 'Extra cheese', value: 'yes' }] }],
    })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADDON_CONFIGURATION_INVALID' },
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('fails closed on a negative server-configured add-on price', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.addon.findMany).mockResolvedValue([
      { name: 'Extra cheese', pricePaisa: -500 },
    ] as never);
    await expect(quoteOrderPricing({
      buyerId,
      storeId,
      items: [{ productId, quantity: 1, customizations: [{ name: 'Extra cheese', value: 'yes' }] }],
    })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADDON_CONFIGURATION_INVALID' },
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('changes the pricing fingerprint when catalogue price changes', async () => {
    vi.mocked(prisma.product.findFirst)
      .mockResolvedValueOnce({ pricePaisa: 4500 } as never)
      .mockResolvedValueOnce({ pricePaisa: 4700 } as never);
    const input = { buyerId, storeId, items: [{ productId, quantity: 1 }] };
    const first = await quoteOrderPricing(input);
    const second = await quoteOrderPricing(input);
    expect(first.pricingFingerprint).not.toBe(second.pricingFingerprint);
    expect(first.totalPaisa).toBe(4500);
    expect(second.totalPaisa).toBe(4700);
  });

  it('refuses order creation when the quoted pricing fingerprint is stale', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const input = { buyerId, storeId, items: [{ productId, quantity: 1 }] };
    await expect(createOrder(input, {}, 'stale-pricing-fingerprint')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CHECKOUT_QUOTE_CHANGED' },
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('rejects a closed store instead of queueing an order it will not accept', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ isOpen: false } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    await expect(
      createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] }),
    ).rejects.toThrow('Store is closed');
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('persists fraud fingerprints and forwards them to recordFraudScore', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(),
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    const recordFraudScore = vi.fn().mockResolvedValue(undefined);
    await createOrder(
      {
        buyerId,
        storeId,
        items: [{ productId, quantity: 1 }],
        deviceId: 'dev-9',
        deliveryAddress: 'Flat 4, MG Road',
      },
      { recordFraudScore },
    );
    expect(prisma.order.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ deviceId: 'dev-9', deliveryAddress: 'Flat 4, MG Road' }),
      }),
    );
    expect(recordFraudScore).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: 'dev-9', deliveryAddress: 'Flat 4, MG Road' }),
    );
  });

  it('rejects unknown product instead of pricing at 0', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue(null);
    await expect(
      createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'BAD_REQUEST' } satisfies Partial<AppError>);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('persists the dropoff coordinates on the order', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(),
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    await createOrder({
      buyerId,
      storeId,
      items: [{ productId, quantity: 1 }],
      deliveryLat: 28.4595,
      deliveryLng: 77.0266,
    });
    expect(prisma.order.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ deliveryLat: 28.4595, deliveryLng: 77.0266 }),
      }),
    );
  });

  it('rejects a half-specified dropoff and out-of-range coordinates', async () => {
    await expect(
      createOrder({
        buyerId,
        storeId,
        items: [{ productId, quantity: 1 }],
        deliveryLat: 28.4595,
      }),
    ).rejects.toThrow('deliveryLat requires deliveryLng');
    await expect(
      createOrder({
        buyerId,
        storeId,
        items: [{ productId, quantity: 1 }],
        deliveryLat: 91,
        deliveryLng: 77,
      }),
    ).rejects.toThrow('deliveryLat must be −90…90');
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('COD: advances to PAYMENT_CONFIRMED at creation (store can accept without PSP)', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const id = crypto.randomUUID();
    let status = 'CREATED';
    const row = () => ({
      id,
      buyerId,
      storeId,
      status,
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
    });
    vi.mocked(prisma.order.create).mockImplementation((async () => row()) as never);
    vi.mocked(prisma.order.findUnique).mockImplementation((async () => row()) as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    // stateful CAS: findUnique must see the status each transition just wrote
    vi.mocked(prisma.order.updateMany).mockImplementation(
      (async (args: { data: { status: string } }) => {
        status = args.data.status;
        return { count: 1 };
      }) as never,
    );
    vi.mocked(prisma.order.update).mockImplementation(
      (async (args: { data: { status: string } }) => {
        status = args.data.status;
        return row();
      }) as never,
    );

    const order = await createOrder({
      buyerId,
      storeId,
      items: [{ productId, quantity: 1 }],
      paymentMethod: 'COD',
    });
    expect(order.status).toBe('PAYMENT_CONFIRMED');
    expect(prisma.order.updateMany).toHaveBeenCalled();
  });

  it('prepaid: stays CREATED until payment hook confirms', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(),
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);

    const order = await createOrder({
      buyerId,
      storeId,
      items: [{ productId, quantity: 1 }],
      paymentMethod: 'PREPAID',
    });
    expect(order.status).toBe('CREATED');
    expect(prisma.order.findUnique).not.toHaveBeenCalled();
  });

  it('hydrates item product name at read; missing relation degrades to null', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const base = { buyerId, storeId, status: 'CREATED', totalPaisa: 4500, createdAt: new Date(), updatedAt: new Date() };
    vi.mocked(prisma.order.create).mockResolvedValueOnce({
      ...base,
      id: crypto.randomUUID(),
      items: [{ id: 'li1', productId, quantity: 1, unitPricePaisa: 4500, product: { name: 'Amul Butter 100g', veg: true } }],
    } as never);
    const withName = await createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] });
    expect(withName.items[0]?.name).toBe('Amul Butter 100g');
    expect(withName.items[0]?.veg).toBe(true);

    vi.mocked(prisma.order.create).mockResolvedValueOnce({
      ...base,
      id: crypto.randomUUID(),
      items: [{ id: 'li2', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    const legacy = await createOrder({ buyerId, storeId, items: [{ productId, quantity: 1 }] });
    expect(legacy.items[0]?.name).toBeNull();
    expect(legacy.items[0]?.veg).toBeNull();
  });

  it('prices from Product.pricePaisa for product in store', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(),
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 9000,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 2, unitPricePaisa: 4500 }],
    } as never);

    const order = await createOrder({ buyerId, storeId, items: [{ productId, quantity: 2 }] });
    expect(order.totalPaisa).toBe(9000);
    expect(order.deliveryNote).toBeNull();

    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(),
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 11_900,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 2, unitPricePaisa: 4500 }],
    } as never);
    const withFee = await createOrder({
      buyerId,
      storeId,
      items: [{ productId, quantity: 2 }],
      deliveryFeePaisa: 2900,
      freeDeliveryAbovePaisa: 19_900,
    });
    expect(withFee.totalPaisa).toBe(11_900);
    expect(prisma.order.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ totalPaisa: 11_900 }),
      }),
    );
    expect(order.items[0]?.unitPricePaisa).toBe(4500);
    expect(prisma.product.findFirst).toHaveBeenCalledWith({
      where: { id: productId, storeId, listed: true },
      select: { pricePaisa: true },
    });
  });

  it('folds priced add-on customizations into the line unit price at the SERVER price', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.addon.findMany).mockResolvedValue([{ name: 'Extra cheese', pricePaisa: 1500 }] as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(),
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 12_000,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 2, unitPricePaisa: 6000 }],
    } as never);

    const order = await createOrder({
      buyerId,
      storeId,
      items: [
        {
          productId,
          quantity: 2,
          // Only active server-catalogued add-ons are accepted and priced.
          customizations: [
            { name: 'Extra cheese', value: '', pricePaisa: -99_999 },
          ],
        },
      ],
    });
    // 4500 base + 1500 server add-on = 6000/unit × 2 = 12_000.
    expect(order.totalPaisa).toBe(12_000);
    const created = vi.mocked(prisma.order.create).mock.lastCall?.[0] as { data: { items: { create: { unitPricePaisa: number }[] } } };
    expect(created?.data?.items?.create?.[0]?.unitPricePaisa).toBe(6000);
  });

  it('saves Stage 20 delivery note and surfaces on timeline', async () => {
    const orderId = crypto.randomUUID();
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    const created = await createOrder({
      buyerId,
      storeId,
      items: [{ productId, quantity: 1 }],
      deliveryNote: '  Leave at door  ',
    });
    expect(created.deliveryNote).toBe('Leave at door');
    expect(await readDeliveryNote(orderId)).toBe('Leave at door');

    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.deliveryNote).toBe('Leave at door');
  });

  it('live ETA: rider position basis when the fix is fresh and the order has a drop-off', async () => {
    const orderId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'IN_TRANSIT',
      totalPaisa: 4500,
      deliveryLat: 28.47,
      deliveryLng: 77.04,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    const getRiderFix = vi.fn().mockResolvedValue({
      lat: 28.5,
      lng: 77.05,
      updatedAt: new Date().toISOString(),
    });
    const etaProvider = vi.fn().mockResolvedValue({ minutes: 6.4, mode: 'straight-line' });
    const eta = await getOrderEta(
      orderId,
      { sub: buyerId, role: 'buyer' },
      { getRiderFix, etaProvider },
    );
    expect(eta.basis).toBe('rider-position');
    expect(eta.mode).toBe('straight-line');
    expect(eta.etaMin).toBe(6);
    expect(eta.etaMax).toBe(7);
    expect(eta.distanceKm).toBeGreaterThan(0);
    expect(eta.lastFixAt).not.toBeNull();
  });

  it('live ETA: falls back to the SLA basis when the rider fix is stale', async () => {
    const orderId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'IN_TRANSIT',
      totalPaisa: 4500,
      deliveryLat: 28.47,
      deliveryLng: 77.04,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    const getRiderFix = vi.fn().mockResolvedValue({
      lat: 28.5,
      lng: 77.05,
      updatedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    });
    const etaProvider = vi.fn().mockResolvedValue({ minutes: 6, mode: 'road' });
    const eta = await getOrderEta(
      orderId,
      { sub: buyerId, role: 'buyer' },
      { getRiderFix, etaProvider },
    );
    // A 30-minute-old fix is not a position — the SLA stands and says so.
    expect(eta.basis).toBe('sla');
    expect(eta.mode).toBeNull();
    expect(etaProvider).not.toHaveBeenCalled();
    expect(eta.lastFixAt).not.toBeNull();
  });

  it('live ETA: SLA basis when the order has no drop-off coordinates', async () => {
    const orderId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'IN_TRANSIT',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    const etaProvider = vi.fn().mockResolvedValue({ minutes: 6, mode: 'road' });
    const eta = await getOrderEta(orderId, { sub: buyerId, role: 'buyer' }, { etaProvider });
    expect(eta.basis).toBe('sla');
    expect(etaProvider).not.toHaveBeenCalled();
  });

  it('live ETA: another buyer cannot read it', async () => {
    const orderId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'IN_TRANSIT',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    await expect(
      getOrderEta(orderId, { sub: 'someone-else', role: 'buyer' }),
    ).rejects.toMatchObject({ statusCode: 403 } satisfies Partial<AppError>);
  });

  it('rejects delivery note over 200 chars', async () => {    await expect(
      createOrder({
        buyerId,
        storeId,
        items: [{ productId, quantity: 1 }],
        deliveryNote: 'x'.repeat(201),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('Stage 33: buyer updates and clears delivery note pre-dispatch', async () => {
    const orderId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);

    const updated = await updateDeliveryNote(orderId, buyerId, '  Ring bell  ');
    expect(updated.deliveryNote).toBe('Ring bell');
    expect(await readDeliveryNote(orderId)).toBe('Ring bell');

    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.deliveryNote).toBe('Ring bell');
    expect(tl.actions.canEditNote).toBe(true);

    const cleared = await updateDeliveryNote(orderId, buyerId, '   ');
    expect(cleared.deliveryNote).toBeNull();
    expect(await readDeliveryNote(orderId)).toBeNull();
  });

  it('Stage 38: delivery note code on create + update', async () => {
    const orderId = crypto.randomUUID();
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    const created = await createOrder({
      buyerId,
      storeId,
      items: [{ productId, quantity: 1 }],
      deliveryNoteCode: 'LEAVE_AT_DOOR',
    });
    expect(created.deliveryNoteCode).toBe('LEAVE_AT_DOOR');
    expect(created.deliveryNote).toBe('Leave at door');

    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const patched = await updateDeliveryNote(orderId, buyerId, 'gate code 12', undefined, {
      code: 'CALL_ON_ARRIVAL',
    });
    expect(patched.deliveryNoteCode).toBe('CALL_ON_ARRIVAL');
    expect(patched.deliveryNote).toBe('gate code 12');
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.deliveryNoteCode).toBe('CALL_ON_ARRIVAL');
    expect(tl.deliveryNote).toBe('gate code 12');
  });

  it('Stage 33: rejects note edit after dispatch', async () => {
    const orderId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'ASSIGNED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    await expect(updateDeliveryNote(orderId, buyerId, 'too late')).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
      details: { code: 'NOTE_NOT_EDITABLE' },
    });
  });

  it('409 when reserveLines fails', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const reserveLines = vi.fn().mockResolvedValue(false);
    await expect(
      createOrder({ buyerId, storeId, items: [{ productId, quantity: 2 }] }, { reserveLines }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    expect(reserveLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 2 }], buyerId);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('reserves then creates when reserveLines succeeds', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 100 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(),
      buyerId,
      storeId,
      status: 'CREATED',
      totalPaisa: 100,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 100 }],
    } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const order = await createOrder(
      { buyerId, storeId, items: [{ productId, quantity: 1 }] },
      { reserveLines },
    );
    expect(order.totalPaisa).toBe(100);
    expect(reserveLines).toHaveBeenCalledOnce();
  });

  it('atomically links the committed order to the buyer-scoped idempotency claim', async () => {
    const id = crypto.randomUUID();
    const key = 'order-intent-atomic-001';
    const payloadHash = 'canonical-request-hash';
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 1200 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id, buyerId, storeId, status: 'CREATED', totalPaisa: 1200,
      createdAt: new Date(), updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 1200 }],
    } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);

    const order = await createOrder(
      { buyerId, storeId, items: [{ productId, quantity: 1 }] },
      { reserveLines },
      undefined,
      { key, payloadHash, claimId: 'claim-1' },
    );
    expect(order.id).toBe(id);
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.orderCreationIdempotency.updateMany).toHaveBeenCalledWith({
      where: { buyerId, key, payloadHash, id: 'claim-1', orderId: null },
      data: { orderId: id },
    });
    expect(reserveLines).toHaveBeenCalledWith(
      storeId, [{ productId, quantity: 1 }], buyerId,
      expect.stringMatching(/^order:create:reserve:[a-f0-9]{64}$/),
    );
  });

  it('rejects creation when the request claim was reclaimed before the transaction linked it', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 1200 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(), buyerId, storeId, status: 'CREATED', totalPaisa: 1200,
      createdAt: new Date(), updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 1200 }],
    } as never);
    vi.mocked(prisma.orderCreationIdempotency.updateMany).mockResolvedValueOnce({ count: 0 } as never);
    await expect(createOrder(
      { buyerId, storeId, items: [{ productId, quantity: 1 }] },
      {},
      undefined,
      { key: 'lost-claim-atomic-001', payloadHash: 'unchanged-request', claimId: 'claim-1' },
    )).rejects.toMatchObject({ statusCode: 409, details: { code: 'ORDER_CREATION_CLAIM_LOST' } });
  });

  it('never releases reserved stock when COD advancement fails after durable order creation', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 1200 } as never);
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(), buyerId, storeId, status: 'CREATED', totalPaisa: 1200,
      createdAt: new Date(), updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 1200 }],
    } as never);
    vi.mocked(prisma.order.findUnique).mockRejectedValueOnce(new Error('COD status DB unavailable'));
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    await expect(createOrder(
      { buyerId, storeId, items: [{ productId, quantity: 1 }], paymentMethod: 'COD' },
      { reserveLines, releaseLines },
    )).rejects.toThrow('COD status DB unavailable');
    expect(releaseLines).not.toHaveBeenCalled();
  });

  it('preserves a keyed stock reservation for same-key recovery on uncertain DB commit', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 1200 } as never);
    vi.mocked(prisma.$transaction).mockRejectedValueOnce(new Error('commit acknowledgement lost'));
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    const input = { buyerId, storeId, items: [{ productId, quantity: 1 }] };
    const identity = { key: 'retry-intent-atomic-001', payloadHash: 'same-request-hash', claimId: 'claim-1' };
    await expect(createOrder(input, { reserveLines, releaseLines }, undefined, identity))
      .rejects.toThrow('commit acknowledgement lost');
    expect(releaseLines).not.toHaveBeenCalled();
    vi.mocked(prisma.order.create).mockResolvedValue({
      id: crypto.randomUUID(), buyerId, storeId, status: 'CREATED', totalPaisa: 1200,
      createdAt: new Date(), updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 1200 }],
    } as never);
    await createOrder(input, { reserveLines, releaseLines }, undefined, identity);
    const firstKey = reserveLines.mock.calls[0]?.[3];
    const secondKey = reserveLines.mock.calls[1]?.[3];
    expect(firstKey).toMatch(/^order:create:reserve:[a-f0-9]{64}$/);
    expect(secondKey).toBe(firstKey);
  });

  it('releases reserved stock when createOrder fails after reserve', async () => {
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 100 } as never);
    vi.mocked(prisma.order.create).mockRejectedValue(new Error('db down'));
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    await expect(
      createOrder(
        { buyerId, storeId, items: [{ productId, quantity: 1 }] },
        { reserveLines, releaseLines },
      ),
    ).rejects.toThrow('db down');
    expect(releaseLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }]);
  });
});

describe('transitionOrder / advanceToPaymentConfirmed', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const orderId = crypto.randomUUID();

  function orderRow(status: string) {
    return {
      id: orderId,
      buyerId,
      storeId,
      status,
      totalPaisa: 100,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId, quantity: 1, unitPricePaisa: 100 }],
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
  });

  it.each([false, true])('releases locked stock snapshot on CANCELLED (substituted=%s)', async (substituted) => {
    const target = substituted ? crypto.randomUUID() : productId;
    const status = substituted ? 'PICKING' : 'CREATED';
    const initial = orderRow(status);
    const locked = { ...initial, items: [{ productId: target, quantity: 1, unitPricePaisa: 100,
      substituteOfProductId: substituted ? productId : null }] };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValue(locked as never)
      .mockResolvedValueOnce(initial as never);
    vi.mocked(prisma.order.update).mockResolvedValue(orderRow('CANCELLED') as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    const releaseLines = vi.fn().mockResolvedValue(true);

    const order = await transitionOrder(orderId, 'CANCELLED', buyerId, { releaseLines });
    expect(order?.status).toBe('CANCELLED');
    expect(order?.items[0]?.productId).toBe(target);
    expect(releaseLines).toHaveBeenCalledOnce();
    expect(releaseLines).toHaveBeenCalledWith(storeId, [{ productId: target, quantity: 1 }], undefined, `${orderId}:CANCELLED`);
  });

  it('blocks order transitions while an add-items mutation is incomplete', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('CREATED') as never);
    vi.mocked(prisma.orderMutationIdempotency.findFirst).mockResolvedValueOnce({
      id: 'pending-add-items',
      state: 'STOCK_RESERVED',
    } as never);

    await expect(
      transitionOrder(orderId, 'CANCELLED', buyerId, {}),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADD_ITEMS_RECOVERY_REQUIRED', mutationState: 'STOCK_RESERVED' },
    });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).not.toHaveBeenCalled();
  });

  it('fails closed when the transactional pending-mutation read fails', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('CREATED') as never);
    vi.mocked(prisma.orderMutationIdempotency.findFirst).mockRejectedValueOnce(
      new Error('pending mutation lookup unavailable'),
    );
    await expect(
      updateOrderStatus(orderId, 'CANCELLED', buyerId),
    ).rejects.toThrow('pending mutation lookup unavailable');
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).not.toHaveBeenCalled();
  });

  describe('assignment claim', () => {
    function setupAssignment() {
      vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PACKED') as never);
      const calls: string[] = [];
      const tx = {
        $queryRaw: vi.fn(async () => { calls.push('lock'); return []; }),
        order: {
          findUnique: vi.fn().mockResolvedValue(orderRow('PACKED')),
          updateMany: vi.fn(async () => { calls.push('cas'); return { count: 1 }; }),
        },
        orderMutationIdempotency: { findFirst: vi.fn().mockResolvedValue(null) },
        dispatchAssignment: {
          findUnique: vi.fn().mockResolvedValue({ status: 'ASSIGNED', riderId: 'rider-1' }),
        },
        dispatchOffer: { updateMany: vi.fn() },
        orderEvent: { create: vi.fn(async () => { calls.push('event'); }) },
      };
      vi.mocked(prisma.$transaction).mockImplementationOnce(async (work) => {
        try {
          const result = await work(tx as never);
          calls.push('commit');
          return result;
        } catch (error) {
          calls.push('rollback');
          throw error;
        }
      });
      const claimAssignment = vi.fn(async (client: unknown) => {
        expect(client).toEqual({ dispatchAssignment: tx.dispatchAssignment, dispatchOffer: tx.dispatchOffer });
        calls.push('claim');
      });
      const onStatusChange = vi.fn(async () => { calls.push('notify'); });
      const assign = () => transitionOrder(orderId, 'ASSIGNED', 'dispatcher', { onStatusChange }, { claimAssignment });
      return { tx, calls, claimAssignment, onStatusChange, assign };
    }

    it('claims once with the locked transaction and notifies after the canonical event commits', async () => {
      const { assign, calls, tx } = setupAssignment();
      await expect(assign()).resolves.toMatchObject({ status: 'ASSIGNED' });
      expect(calls).toEqual(['lock', 'cas', 'claim', 'event', 'commit', 'notify']);
      expect(tx.orderEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ orderId, fromStatus: 'PACKED', toStatus: 'ASSIGNED', actorId: 'dispatcher' }),
      });
    });

    it('propagates a lost claim and rolls back without an event or notification', async () => {
      const { assign, calls, claimAssignment } = setupAssignment();
      const error = new Error('offer already taken');
      claimAssignment.mockRejectedValueOnce(error);
      await expect(assign()).rejects.toBe(error);
      expect(calls).toEqual(['lock', 'cas', 'rollback']);
    });

    it('rolls back a successful claim if appending the event fails', async () => {
      const { assign, calls, tx } = setupAssignment();
      tx.orderEvent.create.mockRejectedValueOnce(new Error('event failed'));
      await expect(assign()).rejects.toThrow('event failed');
      expect(calls).toEqual(['lock', 'cas', 'claim', 'rollback']);
    });

    it.each(['changed status', 'lost version', 'pending mutation'])('skips the claim for %s', async (race) => {
      const { assign, tx, claimAssignment, onStatusChange } = setupAssignment();
      if (race === 'changed status') tx.order.findUnique.mockResolvedValueOnce(orderRow('CANCELLED'));
      if (race === 'lost version') tx.order.updateMany.mockResolvedValueOnce({ count: 0 });
      if (race === 'pending mutation') tx.orderMutationIdempotency.findFirst.mockResolvedValueOnce({ state: 'PREPARED' });
      const code = race === 'pending mutation' ? 'ADD_ITEMS_RECOVERY_REQUIRED' : 'STALE_ORDER_VERSION';
      await expect(assign()).rejects.toMatchObject({ statusCode: 409, details: { code } });
      expect(claimAssignment).not.toHaveBeenCalled();
      expect(tx.orderEvent.create).not.toHaveBeenCalled();
      expect(onStatusChange).not.toHaveBeenCalled();
    });

    it('rejects a claim on another legal transition', async () => {
      const { claimAssignment, tx } = setupAssignment();
      await expect(transitionOrder(orderId, 'CANCELLED', buyerId, {}, { claimAssignment }))
        .rejects.toMatchObject({ statusCode: 409, details: { code: 'INVALID_ORDER_TRANSITION' } });
      expect(claimAssignment).not.toHaveBeenCalled();
      expect(tx.order.updateMany).not.toHaveBeenCalled();
    });

    it.each([
      null,
      { status: 'ASSIGNED', riderId: null },
      { status: 'ASSIGNED', riderId: '  ' },
      { status: 'CREATED', riderId: 'rider-1' },
    ])('rejects an unbacked status update for assignment %j', async (assignment) => {
      const { tx, calls } = setupAssignment();
      tx.dispatchAssignment.findUnique.mockResolvedValueOnce(assignment);
      await expect(transitionOrder(orderId, 'ASSIGNED', 'dispatcher'))
        .rejects.toMatchObject({ statusCode: 409, details: { code: 'ASSIGNMENT_REQUIRED' } });
      expect(calls).toEqual(['lock', 'cas', 'rollback']);
    });

    it('rejects a claim that returned without persisting a rider', async () => {
      const { tx, assign, calls } = setupAssignment();
      tx.dispatchAssignment.findUnique.mockResolvedValueOnce(null);
      await expect(assign()).rejects.toMatchObject({ statusCode: 409, details: { code: 'ASSIGNMENT_REQUIRED' } });
      expect(calls).toEqual(['lock', 'cas', 'claim', 'rollback']);
    });

    it('recovers a previously persisted assignment under the same order lock', async () => {
      const { tx, calls } = setupAssignment();
      await expect(transitionOrder(orderId, 'ASSIGNED', 'reconciler')).resolves.toMatchObject({ status: 'ASSIGNED' });
      expect(tx.dispatchAssignment.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { orderId } }));
      expect(calls).toEqual(['lock', 'cas', 'event', 'commit']);
    });
  });

  it('replays a missed CANCELLED stock release after the status was committed', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('CANCELLED') as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([
      { fromStatus: 'CREATED', toStatus: 'CANCELLED' },
    ] as never);
    const releaseLines = vi.fn().mockResolvedValue(true);

    const order = await reconcileCommittedStockEffects(orderId, { releaseLines });

    expect(order?.status).toBe('CANCELLED');
    expect(releaseLines).toHaveBeenCalledWith(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${orderId}:CANCELLED`,
    );
  });

  it('replays both journalled inventory legs for a committed substitution', async () => {
    const fromProductId = crypto.randomUUID();
    const toProductId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      ...orderRow('PICKING'),
      items: [
        {
          id: 'substituted-line-small',
          productId: toProductId,
          substituteOfProductId: fromProductId,
          quantity: 2,
          unitPricePaisa: 120,
        },
        {
          id: 'substituted-line-large',
          productId: toProductId,
          substituteOfProductId: fromProductId,
          quantity: 3,
          unitPricePaisa: 120,
        },
      ],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);

    const order = await reconcileCommittedStockEffects(orderId, { reserveLines, releaseLines });

    expect(order?.status).toBe('PICKING');
    expect(reserveLines).toHaveBeenCalledOnce();
    expect(reserveLines).toHaveBeenCalledWith(
      storeId,
      [{ productId: toProductId, quantity: 5 }],
      buyerId,
      `${orderId}:SUBSTITUTE:${fromProductId}`,
    );
    expect(releaseLines).toHaveBeenCalledOnce();
    expect(releaseLines).toHaveBeenCalledWith(
      storeId,
      [{ productId: fromProductId, quantity: 5 }],
      undefined,
      `${orderId}:SUBSTITUTE:${fromProductId}:release`,
    );
  });

  it('surfaces a failed original-stock release during substitution recovery', async () => {
    const fromProductId = crypto.randomUUID();
    const toProductId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      ...orderRow('PICKING'),
      items: [{
        id: 'substituted-line',
        productId: toProductId,
        substituteOfProductId: fromProductId,
        quantity: 2,
        unitPricePaisa: 120,
      }],
    } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(false);

    await expect(
      reconcileCommittedStockEffects(orderId, { reserveLines, releaseLines }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'STOCK_SUBSTITUTION_RELEASE_RECOVERY_FAILED' },
    });
    expect(reserveLines).toHaveBeenCalledOnce();
    expect(releaseLines).toHaveBeenCalledOnce();
  });

  it('replays only the persisted returned lines after a partial customer return', async () => {
    const secondProductId = crypto.randomUUID();
    const returnedRow = {
      ...orderRow('RETURNED'),
      items: [
        { id: 'item-returned', productId, quantity: 1, unitPricePaisa: 100 },
        { id: 'item-kept', productId: secondProductId, quantity: 1, unitPricePaisa: 100 },
      ],
    };
    vi.mocked(prisma.order.findUnique).mockResolvedValue(returnedRow as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([
      { fromStatus: 'RETURN_REQUESTED', toStatus: 'RETURNED' },
    ] as never);
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({
      orderItemIds: ['item-returned'],
    } as never);
    const restockLines = vi.fn().mockResolvedValue(true);

    await reconcileCommittedStockEffects(orderId, { restockLines });

    expect(restockLines).toHaveBeenCalledWith(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${orderId}:RETURNED:restock`,
    );
  });

  it('replays DELIVERED stock consumption with the original operation key', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('DELIVERED') as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([
      { fromStatus: 'IN_TRANSIT', toStatus: 'DELIVERED' },
    ] as never);
    const consumeLines = vi.fn().mockResolvedValue(true);

    await reconcileCommittedStockEffects(orderId, { consumeLines });

    expect(consumeLines).toHaveBeenCalledWith(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${orderId}:DELIVERED`,
    );
  });

  it('refuses DELIVERED from IN_TRANSIT without verified proof', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('IN_TRANSIT') as never);
    await expect(transitionOrder(orderId, 'DELIVERED', buyerId, {})).rejects.toMatchObject({
      details: { code: 'PROOF_REQUIRED' },
    });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).not.toHaveBeenCalled();
  });

  it('refuses DELIVERED when the proof is still PENDING', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('IN_TRANSIT') as never);
    vi.mocked(prisma.deliveryProof.findUnique).mockResolvedValue({ status: 'PENDING' } as never);
    await expect(transitionOrder(orderId, 'DELIVERED', buyerId, {})).rejects.toMatchObject({
      details: { code: 'PROOF_REQUIRED' },
    });
  });

  it('consumes stock on DELIVERED', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('IN_TRANSIT') as never);
    vi.mocked(prisma.deliveryProof.findUnique).mockResolvedValue({ status: 'VERIFIED' } as never);
    vi.mocked(prisma.order.update).mockResolvedValue(orderRow('DELIVERED') as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    const consumeLines = vi.fn().mockResolvedValue(true);

    const order = await transitionOrder(orderId, 'DELIVERED', buyerId, { consumeLines });
    expect(order?.status).toBe('DELIVERED');
    expect(consumeLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }], undefined, expect.stringContaining(':DELIVERED'));
  });

  it('records deliveredAt on the DELIVERED transition (weekly settlement keying)', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('IN_TRANSIT') as never);
    vi.mocked(prisma.deliveryProof.findUnique).mockResolvedValue({ status: 'VERIFIED' } as never);
    vi.mocked(prisma.order.update).mockResolvedValue(orderRow('DELIVERED') as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

    await transitionOrder(orderId, 'DELIVERED', buyerId, {});
    const updateCall = vi.mocked(prisma.order.updateMany).mock.calls[0]?.[0] as {
      data: { status: string; deliveredAt?: Date; version: unknown };
    };
    expect(updateCall.data.status).toBe('DELIVERED');
    expect(updateCall.data.deliveredAt).toBeInstanceOf(Date);
  });

  it('releases stock on RETURNED (failed-delivery reverse path)', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('FAILED_DELIVERY') as never);
    vi.mocked(prisma.order.update).mockResolvedValue(orderRow('RETURNED') as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    const releaseLines = vi.fn().mockResolvedValue(true);

    const order = await transitionOrder(orderId, 'RETURNED', buyerId, { releaseLines });
    expect(order?.status).toBe('RETURNED');
    expect(releaseLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }], undefined, expect.stringContaining(':RETURNED'));
  });

  it('invokes onStatusChange after successful transition', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('CREATED') as never);
    vi.mocked(prisma.order.update).mockResolvedValue(orderRow('CANCELLED') as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    const onStatusChange = vi.fn().mockResolvedValue(undefined);
    await transitionOrder(orderId, 'CANCELLED', buyerId, { onStatusChange });
    expect(onStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CANCELLED' }),
      'CREATED',
    );
  });

  it('advances CREATED → PAYMENT_CONFIRMED', async () => {
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(orderRow('CREATED') as never) // advanceToPaymentConfirmed initial read
      .mockResolvedValueOnce(orderRow('CREATED') as never) // first transition preflight
      .mockResolvedValueOnce(orderRow('CREATED') as never) // locked repository re-read
      .mockResolvedValueOnce(orderRow('PENDING_PAYMENT') as never) // second transition preflight
      .mockResolvedValueOnce(orderRow('PENDING_PAYMENT') as never); // locked repository re-read
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

    const order = await advanceToPaymentConfirmed(orderId, buyerId);
    expect(order?.status).toBe('PAYMENT_CONFIRMED');
    expect(prisma.order.updateMany).toHaveBeenCalledTimes(2);
  });

  it('rejects stale version (concurrent transition)', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('CREATED') as never);
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 0 });
    await expect(transitionOrder(orderId, 'CANCELLED', buyerId, {})).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
      details: { code: 'STALE_ORDER_VERSION', orderId },
    });
  });

  describe('ETERNAL_SPLIT menu store (no pick floor)', () => {
    const menuStore = async () => true;
    const stockedStore = async () => false;

    it('creates the picklist on STORE_ACCEPTED for a stocked store', async () => {
      vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PAYMENT_CONFIRMED') as never);
      vi.mocked(prisma.order.update).mockResolvedValue(orderRow('STORE_ACCEPTED') as never);
      vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

      await transitionOrder(orderId, 'STORE_ACCEPTED', buyerId, { isMenuStore: stockedStore });
      expect(prisma.picklist.create).toHaveBeenCalledTimes(1);
    });

    it('creates no picklist for a menu store', async () => {
      vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PAYMENT_CONFIRMED') as never);
      vi.mocked(prisma.order.update).mockResolvedValue(orderRow('STORE_ACCEPTED') as never);
      vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

      await transitionOrder(orderId, 'STORE_ACCEPTED', buyerId, { isMenuStore: menuStore });
      expect(prisma.picklist.create).not.toHaveBeenCalled();
    });

    // ── Mode Q auto-accept (Blinkit shape) ─────────────────────────────────
    // A dark store has no human accept step: payment puts the order straight on
    // the pick floor, so a picker never waits behind an accepted-by-nobody state.
    it('advanceToPaymentConfirmed auto-accepts a dark store and writes the picklist', async () => {
      vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PAYMENT_CONFIRMED') as never);
      vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

      const order = await advanceToPaymentConfirmed(orderId, buyerId, { isMenuStore: stockedStore });

      expect(order?.status).toBe('STORE_ACCEPTED');
      expect(prisma.picklist.create).toHaveBeenCalledTimes(1);
      // The audit trail must show a system actor, not the buyer who paid.
      const eventCall = vi.mocked(prisma.orderEvent.create).mock.calls[0]?.[0] as {
        data: { toStatus: string; actorId: string };
      };
      expect(eventCall.data.toStatus).toBe('STORE_ACCEPTED');
      expect(eventCall.data.actorId).toBe('system:auto-accept');
    });

    it('advanceToPaymentConfirmed leaves a menu store at PAYMENT_CONFIRMED for the kitchen', async () => {
      vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PAYMENT_CONFIRMED') as never);
      vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

      const order = await advanceToPaymentConfirmed(orderId, buyerId, { isMenuStore: menuStore });

      expect(order?.status).toBe('PAYMENT_CONFIRMED');
      expect(prisma.picklist.create).not.toHaveBeenCalled();
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
    });

    it('claims a picker on PICKING for a stocked store', async () => {
      vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('STORE_ACCEPTED') as never);
      vi.mocked(prisma.order.update).mockResolvedValue(orderRow('PICKING') as never);
      vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

      await transitionOrder(orderId, 'PICKING', buyerId, { isMenuStore: stockedStore });
      const call = vi.mocked(prisma.order.updateMany).mock.calls[0]?.[0] as { data: Record<string, unknown> };
      expect(call.data['pickerId']).toBe(buyerId);
    });

    it('claims no picker on PICKING for a menu store', async () => {
      vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('STORE_ACCEPTED') as never);
      vi.mocked(prisma.order.update).mockResolvedValue(orderRow('PICKING') as never);
      vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

      await transitionOrder(orderId, 'PICKING', buyerId, { isMenuStore: menuStore });
      const call = vi.mocked(prisma.order.updateMany).mock.calls[0]?.[0] as { data: Record<string, unknown> };
      expect(call.data['pickerId']).toBeUndefined();
    });

    it('an unset predicate keeps the stocked-store behaviour', async () => {
      vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow('PAYMENT_CONFIRMED') as never);
      vi.mocked(prisma.order.update).mockResolvedValue(orderRow('STORE_ACCEPTED') as never);
      vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);

      await transitionOrder(orderId, 'STORE_ACCEPTED', buyerId, {});
      expect(prisma.picklist.create).toHaveBeenCalledTimes(1);
    });
  });
});

describe('addItemsToPaidOrder', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const orderId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
  });

  it('preserves a PREPARED add-items intent after an ambiguous inventory failure', async () => {
    const paidAt = new Date();
    const retryOrderId = crypto.randomUUID();
    const retryKey = 'add-items-stock-db-retry-0001';
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: retryOrderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 10_000,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 100 } as never);
    const outage = new Error('stock transaction outcome unavailable');
    const reserveLines = vi.fn().mockRejectedValue(outage);
    const releaseLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn();

    await expect(addItemsToPaidOrder(
      retryOrderId,
      [{ productId, quantity: 1 }],
      buyerId,
      retryKey,
      { reserveLines, releaseLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 1_000),
    )).rejects.toBe(outage);

    const pending = await prisma.orderMutationIdempotency.findFirst({
      where: { orderId: retryOrderId, state: { notIn: ['COMPLETED', 'FAILED'] } },
    });
    expect(pending?.state).toBe('PREPARED');
    expect(pending?.key).toBe(retryKey);
    expect(prisma.orderMutationIdempotency.updateMany).not.toHaveBeenCalled();
    expect(releaseLines).not.toHaveBeenCalled();
    expect(onOrderTotalIncreased).not.toHaveBeenCalled();
  });

  it('rejects unpersistable add-items money before stock and payment side effects', async () => {
    const paidAt = new Date();
    const pricedOrderId = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: pricedOrderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 10_000,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 2_147_483_647 } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockResolvedValue({ amountPaisa: 1, status: 'CONFIRMED' });
    await expect(addItemsToPaidOrder(
      pricedOrderId,
      [{ productId, quantity: 1 }],
      buyerId,
      'add-items-money-overflow-0001',
      { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 1000),
    )).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADD_ITEMS_TOTAL_OUT_OF_RANGE' },
    });
    expect(reserveLines).not.toHaveBeenCalled();
    expect(onOrderTotalIncreased).not.toHaveBeenCalled();
    expect(prisma.orderMutationIdempotency.create).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
  });

  it('prices post-checkout add-on customizations from active server catalog records', async () => {
    const addonOrderId = crypto.randomUUID();
    const paidAt = new Date();
    const currentOrder = {
      id: addonOrderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'base-item', productId, quantity: 1, unitPricePaisa: 4500, customizations: null }],
    };
    vi.mocked(prisma.order.findUnique).mockResolvedValue(currentOrder as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.addon.findMany).mockResolvedValue([
      { name: 'Extra cheese', pricePaisa: 1500 },
    ] as never);
    vi.mocked(prisma.orderItem.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      ...currentOrder,
      totalPaisa: 10_500,
      items: currentOrder.items,
    } as never);

    const reserveLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockImplementation(
      async (_id: string, amountPaisa: number) => ({ amountPaisa, status: 'CONFIRMED' }),
    );
    const result = await addItemsToPaidOrder(
      addonOrderId,
      [{
        productId,
        quantity: 1,
        customizations: [
          // A caller cannot waive a priced add-on by submitting zero.
          { name: 'Extra cheese', value: '', pricePaisa: 0 },
        ],
      }],
      buyerId,
      'add-items-server-priced-0001',
      { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 60_000),
    );

    expect(prisma.addon.findMany).toHaveBeenCalledWith({
      where: { storeId, productId, active: true },
      select: { name: true, pricePaisa: true },
    });
    expect(result.addedPaisa).toBe(6_000);
    expect(result.paymentAmountPaisa).toBe(10_500);
    expect(onOrderTotalIncreased).toHaveBeenCalledWith(addonOrderId, 10_500);
    expect(reserveLines).toHaveBeenCalledWith(
      storeId,
      [{ productId, quantity: 1 }],
      buyerId,
      `${addonOrderId}:ADD_ITEMS:add-items-server-priced-0001`,
    );
    const created = vi.mocked(prisma.orderItem.create).mock.lastCall?.[0] as {
      data: { unitPricePaisa: number; customizations: { name: string; pricePaisa: number }[] };
    };
    expect(created.data.unitPricePaisa).toBe(6_000);
    expect(created.data.customizations).toEqual([
      { name: 'Extra cheese', value: '', pricePaisa: 1_500 },
    ]);
  });

  it('rejects unknown post-checkout add-ons before stock or payment effects', async () => {
    const addonOrderId = crypto.randomUUID();
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: addonOrderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'original', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.addon.findMany).mockResolvedValue([]);

    const reserveLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn();
    await expect(addItemsToPaidOrder(
      addonOrderId,
      [{
        productId,
        quantity: 1,
        customizations: [{ name: 'Unlisted paid topping', value: 'yes', pricePaisa: 0 }],
      }],
      buyerId,
      'add-items-unlisted-addon-0001',
      { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 1000),
    )).rejects.toMatchObject({
      statusCode: 400,
      details: { code: 'ADDON_NOT_AVAILABLE' },
    });
    expect(reserveLines).not.toHaveBeenCalled();
    expect(onOrderTotalIncreased).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
  });

  it('fails closed when the add-items feature gate is not wired', async () => {
    const gateOrderId = crypto.randomUUID();
    const gateBuyerId = crypto.randomUUID();
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: gateOrderId,
      buyerId: gateBuyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [],
    } as never);

    await expect(
      addItemsToPaidOrder(gateOrderId, [{ productId, quantity: 1 }], gateBuyerId, 'gate-unwired-0001'),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'FEATURE_FLAG_UNAVAILABLE', flag: 'add_items_after_checkout' },
    });
    expect(prisma.orderMutationIdempotency.create).not.toHaveBeenCalled();
    expect(prisma.product.findFirst).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
  });

  it('requires an unfinished add-items mutation to resume with its original key before a new add starts', async () => {
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    await prisma.orderMutationIdempotency.create({
      data: {
        orderId,
        buyerId,
        key: 'add-items-original-0001',
        payloadHash: 'original-payload',
        state: 'STOCK_RESERVED',
        stockOperationKey: `${orderId}:ADD_ITEMS:add-items-original-0001`,
        pricedLines: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
        baseTotalPaisa: 4500,
        addTotalPaisa: 4500,
        windowMsRemaining: 120000,
        expiresAt: new Date(Date.now() + 120000),
      },
    });
    const reserveLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockResolvedValue({ amountPaisa: 9000, status: 'CONFIRMED' });

    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 1 }],
        buyerId,
        'add-items-different-0001',
        { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADD_ITEMS_RECOVERY_REQUIRED', pendingMutationState: 'STOCK_RESERVED' },
    });
    expect(reserveLines).not.toHaveBeenCalled();
    expect(onOrderTotalIncreased).not.toHaveBeenCalled();
    expect(prisma.orderMutationLease.upsert).not.toHaveBeenCalled();
  });

  it('refreshes the order after lease acquisition before creating a new mutation', async () => {
    const staleOrderId = crypto.randomUUID();
    const paidAt = new Date();
    const staleOrder = {
      id: staleOrderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'stale-line', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    const currentOrder = {
      ...staleOrder,
      totalPaisa: 9000,
      items: [{ id: 'current-line', productId, quantity: 2, unitPricePaisa: 4500 }],
    };
    // The first read predates another successful order mutation; every read
    // after the lease sees the current committed total.
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(staleOrder as never)
      .mockResolvedValue(currentOrder as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      ...currentOrder,
      totalPaisa: 13_500,
    } as never);

    const reserveLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockImplementation(
      async (_id: string, amountPaisa: number) => ({ amountPaisa, status: 'CONFIRMED' }),
    );
    const result = await addItemsToPaidOrder(
      staleOrderId,
      [{ productId, quantity: 1 }],
      buyerId,
      'add-items-rebased-0001',
      { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 60_000),
    );

    const created = vi.mocked(prisma.orderMutationIdempotency.create).mock.lastCall?.[0] as {
      data: { baseTotalPaisa: number };
    };
    expect(created.data.baseTotalPaisa).toBe(9000);
    expect(onOrderTotalIncreased).toHaveBeenCalledWith(staleOrderId, 13_500);
    expect(result.addedPaisa).toBe(4500);
    expect(result.totalPaisa).toBe(13_500);
  });

  it('marks a still-PREPARED mutation failed when the order advances before stock reservation', async () => {
    const racingOrderId = crypto.randomUUID();
    const paidAt = new Date();
    const eligibleOrder = {
      id: racingOrderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'line-1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    const advancedOrder = { ...eligibleOrder, status: 'PICKING' };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(eligibleOrder as never) // pre-lease ownership read
      .mockResolvedValueOnce(eligibleOrder as never) // fresh post-lease prepare read
      .mockResolvedValueOnce(eligibleOrder as never) // locked repository check before PREPARED insert
      .mockResolvedValueOnce(advancedOrder as never); // order advanced after intent commit
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);

    const reserveLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockResolvedValue({ amountPaisa: 9000, status: 'CONFIRMED' });
    await expect(
      addItemsToPaidOrder(
        racingOrderId,
        [{ productId, quantity: 1 }],
        buyerId,
        'add-items-order-advanced-0001',
        { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 60_000),
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADD_ITEMS_INVALID_STATUS' },
    });

    const mutation = await prisma.orderMutationIdempotency.findUnique({
      where: {
        orderId_buyerId_key: {
          orderId: racingOrderId,
          buyerId,
          key: 'add-items-order-advanced-0001',
        },
      },
    });
    expect(mutation).toMatchObject({
      state: 'FAILED',
      lastErrorCode: 'ADD_ITEMS_INVALID_STATUS',
    });
    expect(reserveLines).not.toHaveBeenCalled();
    expect(onOrderTotalIncreased).not.toHaveBeenCalled();
  });

  it('adds item when PAYMENT_CONFIRMED within window', async () => {
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({
      createdAt: paidAt,
    } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.orderItem.update).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 9000,
      createdAt: paidAt,
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 2, unitPricePaisa: 4500 }],
    } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockImplementation(async (_id: string, amountPaisa: number) => ({ amountPaisa, status: 'CONFIRMED' }));
    const order = await addItemsToPaidOrder(
      orderId,
      [{ productId, quantity: 1 }],
      buyerId,
      'add-items-success-0001',
      { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 60_000),
    );
    expect(order.totalPaisa).toBe(9000);
    expect(order.addedPaisa).toBe(4500);
    expect(order.paymentAmountPaisa).toBe(9000);
    expect(order.addItemsWindowMsRemaining).toBeLessThanOrEqual(ADD_ITEMS_WINDOW_MS);
    expect(reserveLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }], buyerId, expect.stringContaining(':ADD_ITEMS'));
    expect(onOrderTotalIncreased).toHaveBeenCalledWith(orderId, 9000);

    const updatedOrder = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 9000,
      createdAt: paidAt,
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 2, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique).mockResolvedValue(updatedOrder as never);
    const replay = await addItemsToPaidOrder(
      orderId,
      [{ productId, quantity: 1 }],
      buyerId,
      'add-items-success-0001',
      { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 70_000),
    );
    expect(replay.totalPaisa).toBe(9000);
    expect(reserveLines).toHaveBeenCalledOnce();
    expect(onOrderTotalIncreased).toHaveBeenCalledOnce();
    expect(prisma.orderItem.update).toHaveBeenCalledOnce();

    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 2 }],
        buyerId,
        'add-items-success-0001',
        { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 80_000),
      ),
    ).rejects.toMatchObject({ details: { code: 'IDEMPOTENCY_KEY_CONFLICT' } });
    expect(reserveLines).toHaveBeenCalledOnce();

    // A different key represents a deliberate second add, even with identical lines.
    vi.mocked(prisma.order.findUnique).mockResolvedValue(updatedOrder as never);
    vi.mocked(prisma.order.update).mockResolvedValueOnce({
      ...updatedOrder,
      totalPaisa: 13500,
      items: [{ id: 'oi1', productId, quantity: 3, unitPricePaisa: 4500 }],
    } as never);
    const deliberateSecondAdd = await addItemsToPaidOrder(
      orderId,
      [{ productId, quantity: 1 }],
      buyerId,
      'add-items-second-0001',
      { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 90_000),
    );
    expect(deliberateSecondAdd.totalPaisa).toBe(13500);
    expect(reserveLines).toHaveBeenCalledTimes(2);
    expect(reserveLines.mock.calls[1]?.[3]).toBe(`${orderId}:ADD_ITEMS:add-items-second-0001`);
    expect(onOrderTotalIncreased).toHaveBeenCalledTimes(2);
    expect(onOrderTotalIncreased).toHaveBeenLastCalledWith(orderId, 13500);
  });

  it('W6 IDOR: another buyer cannot add items to a paid order (service fails closed)', async () => {
    const paidAt = new Date(Date.now() - 60_000);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId: 'someone-else',
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockResolvedValue({ amountPaisa: 9000, status: 'CONFIRMED' });
    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 1 }],
        buyerId, // NOT the order's buyer
        'add-items-idor-000001',
        { reserveLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 60_000),
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    // Nothing touched: no stock reserved, no payment raised, no items written.
    expect(reserveLines).not.toHaveBeenCalled();
    expect(onOrderTotalIncreased).not.toHaveBeenCalled();
    expect(prisma.orderItem.update).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
  });

  it('a refused payment sync commits nothing: no items, stock released, error surfaces', async () => {
    const paidAt = new Date(Date.now() - 60_000);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    // The money cannot absorb the delta (captured real-PSP payment).
    const onOrderTotalIncreased = vi.fn().mockRejectedValue(
      Object.assign(new Error('Cannot raise a captured amount'), {
        statusCode: 409,
        details: { code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE' },
      }),
    );
    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 1 }],
        buyerId,
        'add-items-captured-0001',
        { reserveLines, releaseLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 60_000),
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    // Nothing was appended: the order keeps its paid total.
    expect(prisma.orderItem.update).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
    expect(prisma.order.update).not.toHaveBeenCalled();
    // The reserved stock went back.
    expect(releaseLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }], undefined, expect.stringContaining(':ADD_ITEMS'));
  });

  it('compensates a confirmed-payment decrease rejection without appending items', async () => {
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockRejectedValue(
      Object.assign(new Error('Confirmed payment cannot be lowered'), {
        statusCode: 409,
        details: { code: 'AMOUNT_SYNC_DECREASE_FORBIDDEN' },
      }),
    );
    const key = 'add-items-decrease-rejected-0001';
    await expect(addItemsToPaidOrder(
      orderId,
      [{ productId, quantity: 1 }],
      buyerId,
      key,
      { reserveLines, releaseLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 1_000),
    )).rejects.toMatchObject({
      details: { code: 'AMOUNT_SYNC_DECREASE_FORBIDDEN', terminal: true },
    });

    expect(releaseLines).toHaveBeenCalledWith(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${orderId}:ADD_ITEMS:${key}:rollback`,
    );
    expect(prisma.orderItem.update).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
    const mutation = await prisma.orderMutationIdempotency.findFirst({
      where: { orderId, state: { notIn: ['COMPLETED'] } },
    });
    expect(mutation?.state).toBe('FAILED');
  });

  it('allows COD add-items without a PSP payment callback or Payment row', async () => {
    const paidAt = new Date();
    const codOrder = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      paymentMethod: 'COD',
      totalPaisa: 4500,
      codDuePaisa: 4500,
      codCollectedPaisa: 0,
      codStatus: 'UNPAID',
      version: 3,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique).mockResolvedValue(codOrder as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.orderItem.update).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      ...codOrder,
      totalPaisa: 9000,
      codDuePaisa: 9000,
      items: [{ id: 'oi1', productId, quantity: 2, unitPricePaisa: 4500 }],
    } as never);

    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    const result = await addItemsToPaidOrder(
      orderId,
      [{ productId, quantity: 1 }],
      buyerId,
      'add-items-cod-no-psp-0001',
      { reserveLines, releaseLines, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 60_000),
    );

    expect(result.totalPaisa).toBe(9000);
    expect(result.codDuePaisa).toBe(9000);
    expect(result.codStatus).toBe('UNPAID');
    expect(result.paymentAmountPaisa).toBeNull();
    expect(prisma.order.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        totalPaisa: 9000,
        codDuePaisa: 9000,
        codStatus: 'UNPAID',
        version: { increment: 1 },
      }),
    }));
    expect(reserveLines).toHaveBeenCalledOnce();
    expect(releaseLines).not.toHaveBeenCalled();
  });

  it('reopens a fully collected COD balance when add-items increases the amount due', async () => {
    const paidAt = new Date();
    const codOrder = {
      id: orderId,
      buyerId,
      storeId,
      status: 'STORE_ACCEPTED',
      paymentMethod: 'COD',
      totalPaisa: 4500,
      codDuePaisa: 4500,
      codCollectedPaisa: 4500,
      codStatus: 'PAID',
      version: 8,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique).mockResolvedValue(codOrder as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      ...codOrder,
      totalPaisa: 9000,
      codDuePaisa: 9000,
      codStatus: 'PARTIAL',
      items: [{ id: 'oi1', productId, quantity: 2, unitPricePaisa: 4500 }],
    } as never);

    const reserveLines = vi.fn().mockResolvedValue(true);
    const result = await addItemsToPaidOrder(
      orderId,
      [{ productId, quantity: 1 }],
      buyerId,
      'add-items-cod-reopen-paid-0001',
      { reserveLines, isFeatureEnabled: async () => true },
      new Date(paidAt.getTime() + 60_000),
    );

    expect(result.totalPaisa).toBe(9000);
    expect(result.codDuePaisa).toBe(9000);
    expect(result.codCollectedPaisa).toBe(4500);
    expect(result.codStatus).toBe('PARTIAL');
    expect(prisma.order.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        totalPaisa: 9000,
        codDuePaisa: 9000,
        codStatus: 'PARTIAL',
        version: { increment: 1 },
      }),
    }));
  });

  it('resumes COMPENSATING with the original payment failure reason', async () => {
    const recoveryOrderId = crypto.randomUUID();
    const key = 'add-items-recover-payment-missing-0001';
    const lines = [{ productId, quantity: 1 }];
    const payloadHash = createHash('sha256')
      .update(JSON.stringify({
        operation: 'ADD_ITEMS',
        orderId: recoveryOrderId,
        buyerId,
        lines: [{ productId, quantity: 1, customizations: [] }],
      }))
      .digest('hex');
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: recoveryOrderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      paymentMethod: 'PREPAID',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    await prisma.orderMutationIdempotency.create({
      data: {
        orderId: recoveryOrderId,
        buyerId,
        key,
        payloadHash,
        state: 'COMPENSATING',
        lastErrorCode: 'ADD_ITEMS_PAYMENT_MISSING',
        stockOperationKey: `${recoveryOrderId}:ADD_ITEMS:${key}`,
        pricedLines: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
        baseTotalPaisa: 4500,
        addTotalPaisa: 4500,
        windowMsRemaining: 120000,
        expiresAt: new Date(Date.now() + 120000),
      },
    });
    const releaseLines = vi.fn().mockResolvedValue(true);
    const reserveLines = vi.fn();

    await expect(
      addItemsToPaidOrder(
        recoveryOrderId,
        lines,
        buyerId,
        key,
        // A kill switch must stop new intents, not strand an admitted compensation.
        { releaseLines, reserveLines, isFeatureEnabled: async () => false },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADD_ITEMS_PAYMENT_MISSING' },
    });

    expect(releaseLines).toHaveBeenCalledWith(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${recoveryOrderId}:ADD_ITEMS:${key}:rollback`,
    );
    expect(reserveLines).not.toHaveBeenCalled();
    await expect(
      prisma.orderMutationIdempotency.findUnique({
        where: { orderId_buyerId_key: { orderId: recoveryOrderId, buyerId, key } },
      }),
    ).resolves.toMatchObject({
      state: 'FAILED',
      lastErrorCode: 'ADD_ITEMS_PAYMENT_MISSING',
    });
  });

  it('persists insufficient stock as a terminal add-items result for the idempotency key', async () => {
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      paymentMethod: 'COD',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const reserveLines = vi.fn().mockResolvedValue(false);

    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 1 }],
        buyerId,
        'add-items-insufficient-0001',
        { reserveLines, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 60_000),
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: {
        code: 'INSUFFICIENT_STOCK',
        terminal: true,
        retryWithSameIdempotencyKey: false,
      },
    });

    expect(reserveLines).toHaveBeenCalledOnce();
    await expect(
      prisma.orderMutationIdempotency.findUnique({
        where: { orderId_buyerId_key: { orderId, buyerId, key: 'add-items-insufficient-0001' } },
      }),
    ).resolves.toMatchObject({ state: 'FAILED', lastErrorCode: 'INSUFFICIENT_STOCK' });

    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 1 }],
        buyerId,
        'add-items-insufficient-0001',
        { reserveLines, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 90_000),
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'INSUFFICIENT_STOCK', terminal: true },
    });
    expect(reserveLines).toHaveBeenCalledOnce();
  });

  it('compensates PREPAID stock when payment synchronization is not configured', async () => {
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      paymentMethod: 'PREPAID',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);

    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 1 }],
        buyerId,
        'add-items-prepaid-no-sync-001',
        { reserveLines, releaseLines, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 60_000),
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADD_ITEMS_PAYMENT_SYNC_UNAVAILABLE' },
    });

    expect(releaseLines).toHaveBeenCalledWith(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${orderId}:ADD_ITEMS:add-items-prepaid-no-sync-001:rollback`,
    );
    expect(prisma.orderItem.update).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
    expect(prisma.order.update).not.toHaveBeenCalled();
    await expect(
      prisma.orderMutationIdempotency.findUnique({
        where: { orderId_buyerId_key: { orderId, buyerId, key: 'add-items-prepaid-no-sync-001' } },
      }),
    ).resolves.toMatchObject({ state: 'FAILED', lastErrorCode: 'ADD_ITEMS_PAYMENT_SYNC_UNAVAILABLE' });
  });

  it.each([
    { label: 'missing Payment row', payment: null, code: 'ADD_ITEMS_PAYMENT_MISSING' },
    { label: 'FAILED payment', payment: { amountPaisa: 9000, status: 'FAILED' }, code: 'ADD_ITEMS_PAYMENT_NOT_CONFIRMED' },
    { label: 'REFUNDED payment', payment: { amountPaisa: 9000, status: 'REFUNDED' }, code: 'ADD_ITEMS_PAYMENT_NOT_CONFIRMED' },
    { label: 'PENDING payment', payment: { amountPaisa: 9000, status: 'PENDING' }, code: 'ADD_ITEMS_PAYMENT_NOT_CONFIRMED' },
    { label: 'wrong confirmed amount', payment: { amountPaisa: 4500, status: 'CONFIRMED' }, code: 'ADD_ITEMS_PAYMENT_AMOUNT_MISMATCH' },
  ])('does not append PREPAID lines for $label', async ({ payment, code }) => {
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      paymentMethod: 'PREPAID',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    const onOrderTotalIncreased = vi.fn().mockResolvedValue(payment);

    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 1 }],
        buyerId,
        'add-items-payment-boundary-0001',
        { reserveLines, releaseLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 60_000),
      ),
    ).rejects.toMatchObject({ statusCode: 409, details: { code } });

    expect(releaseLines).toHaveBeenCalledWith(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${orderId}:ADD_ITEMS:add-items-payment-boundary-0001:rollback`,
    );
    expect(prisma.orderItem.update).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
    expect(prisma.order.update).not.toHaveBeenCalled();
    await expect(
      prisma.orderMutationIdempotency.findUnique({
        where: { orderId_buyerId_key: { orderId, buyerId, key: 'add-items-payment-boundary-0001' } },
      }),
    ).resolves.toMatchObject({ state: 'FAILED', lastErrorCode: code });
  });

  it('rejects after window', async () => {
    const paidAt = new Date(Date.now() - ADD_ITEMS_WINDOW_MS - 1000);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    await expect(
      addItemsToPaidOrder(orderId, [{ productId, quantity: 1 }], buyerId, 'add-items-expired-0001', {
        isFeatureEnabled: async () => true,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects a new add-items intent when add_items_after_checkout is disabled', async () => {
    const gateOrderId = crypto.randomUUID();
    const gateBuyerId = crypto.randomUUID();
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: gateOrderId,
      buyerId: gateBuyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [],
    } as never);
    const reserveLines = vi.fn();

    await expect(
      addItemsToPaidOrder(gateOrderId, [{ productId, quantity: 1 }], gateBuyerId, 'add-items-disabled-0001', {
        reserveLines,
        isFeatureEnabled: async (k) => k !== 'add_items_after_checkout',
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'FEATURE_DISABLED', flag: 'add_items_after_checkout' },
    });
    expect(prisma.orderMutationIdempotency.create).not.toHaveBeenCalled();
    expect(reserveLines).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
  });

  it('rechecks the feature flag immediately before persisting a new mutation', async () => {
    const gateOrderId = crypto.randomUUID();
    const gateBuyerId = crypto.randomUUID();
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: gateOrderId,
      buyerId: gateBuyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: paidAt } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({ pricePaisa: 4500 } as never);
    const reserveLines = vi.fn();
    let gateReads = 0;

    await expect(
      addItemsToPaidOrder(gateOrderId, [{ productId, quantity: 1 }], gateBuyerId, 'add-items-flag-race-0001', {
        reserveLines,
        isFeatureEnabled: async () => ++gateReads === 1,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'FEATURE_DISABLED', flag: 'add_items_after_checkout' },
    });

    expect(gateReads).toBe(2);
    expect(prisma.product.findFirst).toHaveBeenCalledOnce();
    expect(prisma.orderMutationIdempotency.create).not.toHaveBeenCalled();
    expect(reserveLines).not.toHaveBeenCalled();
    expect(prisma.orderItem.create).not.toHaveBeenCalled();
  });

  it('rejects a non-owner buyer before reserving stock (W6 IDOR)', async () => {
    const paidAt = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId, // order belongs to buyerId…
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: paidAt,
      updatedAt: paidAt,
      items: [],
    } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn();
    const onOrderTotalIncreased = vi.fn();
    const strangerId = crypto.randomUUID(); // …the actor is someone else.
    await expect(
      addItemsToPaidOrder(
        orderId,
        [{ productId, quantity: 1 }],
        strangerId,
        'add-items-stranger-0001',
        { reserveLines, releaseLines, onOrderTotalIncreased, isFeatureEnabled: async () => true },
        new Date(paidAt.getTime() + 60_000),
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    // Nothing was appended to the victim's order and no stock moved.
    expect(prisma.product.findFirst).not.toHaveBeenCalled();
    expect(reserveLines).not.toHaveBeenCalled();
    expect(releaseLines).not.toHaveBeenCalled();
    expect(onOrderTotalIncreased).not.toHaveBeenCalled();
    expect(prisma.order.update).not.toHaveBeenCalled();
  });
});

describe('substituteOrderItem', () => {
  const storeId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const fromProductId = crypto.randomUUID();
  const toProductId = crypto.randomUUID();
  const orderId = crypto.randomUUID();

  function pickingOrder(): NonNullable<Awaited<ReturnType<typeof prisma.order.findUnique>>> {
    return {
      id: orderId,
      buyerId,
      storeId,
      status: 'PICKING',
      pickerId: 'picker-1',
      totalPaisa: 10_000,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }],
    } as never;
  }

  function mockProduct(pid: string, pricePaisa: number, category: string) {
    vi.mocked(prisma.product.findFirst)
      .mockResolvedValueOnce({ pricePaisa, category } as never)
      .mockResolvedValueOnce(null);
    void pid;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
  });

  it('swaps item in place and reports delta', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder() as never)
      .mockResolvedValueOnce(pickingOrder() as never);
    vi.mocked(prisma.product.findFirst)
      .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' } as never)
      .mockResolvedValueOnce({ pricePaisa: 1200, category: 'Dairy' } as never);
    vi.mocked(prisma.orderItem.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
      id: orderId,
      buyerId,
      storeId,
      status: 'PICKING',
      totalPaisa: 10_000,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [
        {
          productId: toProductId,
          quantity: 2,
          unitPricePaisa: 1200,
          substituteOfProductId: fromProductId,
        },
      ],
    } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    const onSubstituted = vi.fn().mockResolvedValue(undefined);

    const r = await substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, {
      reserveLines,
      releaseLines,
      onSubstituted,
    });
    expect(r.items[0]?.productId).toBe(toProductId);
    expect(r.items[0]?.substituteOfProductId).toBe(fromProductId);
    expect(r.substitutionDeltaPaisa).toBe(400);
    expect(reserveLines).toHaveBeenCalledWith(storeId, [
      { productId: toProductId, quantity: 2 },
    ], buyerId, expect.stringContaining(':SUBSTITUTE:'));
    expect(releaseLines).toHaveBeenCalledWith(storeId, [
      { productId: fromProductId, quantity: 2 },
    ], undefined, expect.stringContaining(':SUBSTITUTE:'));
    expect(onSubstituted).toHaveBeenCalledTimes(1);
    // timeline annotation recorded with substitution detail
    expect(prisma.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fromStatus: 'PICKING',
          toStatus: 'PICKING',
          note: expect.stringContaining('Substituted'),
        }),
      }),
    );
  });

  it('reserves and releases the aggregate quantity across duplicate source-product lines', async () => {
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce({
        ...pickingOrder(),
        items: [
          { productId: fromProductId, quantity: 2, unitPricePaisa: 1000, customizations: [{ name: 'Size', value: 'Small' }] },
          { productId: fromProductId, quantity: 3, unitPricePaisa: 1100, customizations: [{ name: 'Size', value: 'Large' }] },
        ],
      } as never)
      .mockResolvedValueOnce({
        ...pickingOrder(),
        items: [
          { productId: fromProductId, quantity: 2, unitPricePaisa: 1000, customizations: [{ name: 'Size', value: 'Small' }] },
          { productId: fromProductId, quantity: 3, unitPricePaisa: 1100, customizations: [{ name: 'Size', value: 'Large' }] },
        ],
      } as never)
      .mockResolvedValueOnce({
        ...pickingOrder(),
        items: [
          { productId: toProductId, quantity: 2, unitPricePaisa: 1200, substituteOfProductId: fromProductId },
          { productId: toProductId, quantity: 3, unitPricePaisa: 1200, substituteOfProductId: fromProductId },
        ],
      } as never);
    vi.mocked(prisma.product.findFirst)
      .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' } as never)
      .mockResolvedValueOnce({ pricePaisa: 1200, category: 'Dairy' } as never);
    vi.mocked(prisma.orderItem.updateMany).mockResolvedValue({ count: 2 } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    const releaseLines = vi.fn().mockResolvedValue(true);
    const onSubstituted = vi.fn().mockResolvedValue(undefined);

    const result = await substituteOrderItem(
      orderId,
      fromProductId,
      toProductId,
      { storeId, sub: 'picker-1' },
      { reserveLines, releaseLines, onSubstituted },
    );

    expect(result.items).toHaveLength(2);
    expect(result.substitutionDeltaPaisa).toBe(700);
    expect(reserveLines).toHaveBeenCalledOnce();
    expect(reserveLines).toHaveBeenCalledWith(
      storeId,
      [{ productId: toProductId, quantity: 5 }],
      buyerId,
      `${orderId}:SUBSTITUTE:${fromProductId}`,
    );
    expect(releaseLines).toHaveBeenCalledOnce();
    expect(releaseLines).toHaveBeenCalledWith(
      storeId,
      [{ productId: fromProductId, quantity: 5 }],
      undefined,
      `${orderId}:SUBSTITUTE:${fromProductId}:release`,
    );
    expect(onSubstituted).toHaveBeenCalledWith(
      expect.objectContaining({ items: expect.arrayContaining([
        expect.objectContaining({ productId: toProductId, quantity: 2 }),
        expect.objectContaining({ productId: toProductId, quantity: 3 }),
      ]) }),
      expect.objectContaining({ quantity: 5, deltaPaisa: 700 }),
    );
  });

  it.each(['same-target', 'different-target', 'unchanged', 'read-failure', 'other-store'] as const)(
    'atomic acknowledgement failure does not replay effects: %s', async (mode) => {
      const initial = { ...pickingOrder(), items: [{ id: 'line-1', productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }] };
      const committed = { ...initial, storeId: mode === 'other-store' ? 'other-store' : storeId,
        items: [{ id: 'line-1', productId: mode === 'different-target' ? 'other-target' : toProductId,
          quantity: 2, unitPricePaisa: 1200, substituteOfProductId: fromProductId }] };
      const read = vi.mocked(prisma.order.findUnique);
      read.mockResolvedValueOnce(initial as never);
      if (mode === 'read-failure') read.mockRejectedValueOnce(new Error('read unavailable'));
      else read.mockResolvedValueOnce((mode === 'unchanged' ? initial : committed) as never);
      vi.mocked(prisma.product.findFirst)
        .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' } as never)
        .mockResolvedValueOnce({ pricePaisa: 1200, category: 'Dairy' } as never);
      vi.mocked(prisma.$transaction).mockRejectedValueOnce(new Error('commit acknowledgement unavailable'));
      const atomic = vi.fn().mockResolvedValue(undefined);
      const reserveLines = vi.fn().mockResolvedValue(true);
      const releaseLines = vi.fn().mockResolvedValue(true);
      const onSubstituted = vi.fn();
      const run = substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, {
        swapOrderStockInTransaction: atomic, reserveLines, releaseLines, onSubstituted,
      });
      if (mode === 'same-target' || mode === 'different-target') {
        await expect(run).rejects.toMatchObject({ statusCode: 409, details: {
          code: 'ALREADY_SUBSTITUTED', refreshRequired: true, sameTarget: mode === 'same-target',
        } });
      } else {
        await expect(run).rejects.toThrow('commit acknowledgement unavailable');
      }
      expect(prisma.$transaction).toHaveBeenCalledOnce();
      expect(reserveLines).not.toHaveBeenCalled();
      expect(releaseLines).not.toHaveBeenCalled();
      expect(onSubstituted).not.toHaveBeenCalled();
    },
  );

  // Stock journal simulation: a lost acknowledgement must not compensate a
  // committed intent or make the reservation identity unusable on retry.
  it.each(['before-commit', 'lost-commit-ack', 'read-failure', 'different-target', 'release-false'] as const)(
    'keeps replacement stock consistent when substitution fails %s',
    async (failureMode) => {
      let current = pickingOrder();
      let failedOnce = false;
      let reads = 0;
      let replacementHard = 0;
      let originalHard = 2;
      const journal = new Set<string>();
      const reserveLines = vi.fn(async (
        _storeId: string, lines: { productId: string; quantity: number }[],
        _holderKey?: string, key?: string,
      ) => {
        if (!key) throw new Error('expected durable reserve key');
        if (journal.has(key)) return true;
        replacementHard += lines.reduce((sum, line) => sum + line.quantity, 0);
        journal.add(key);
        return true;
      });
      const releaseLines = vi.fn(async (
        _storeId: string, lines: { productId: string; quantity: number }[],
        _holderKey?: string, key?: string,
      ) => {
        if (!key) throw new Error('expected durable release key');
        if (failureMode === 'release-false') return false;
        if (journal.has(key)) return true;
        for (const line of lines) {
          if (line.productId === toProductId) replacementHard -= line.quantity;
          if (line.productId === fromProductId) originalHard -= line.quantity;
        }
        journal.add(key);
        return true;
      });
      const readOrder = vi.mocked(prisma.order.findUnique);
      const readProduct = vi.mocked(prisma.product.findFirst);
      const writeItems = vi.mocked(prisma.orderItem.updateMany);
      (readOrder as any).mockImplementation(async () => {
        reads += 1;
        if (failureMode === 'read-failure' && reads === 3) throw new Error('verification read unavailable');
        return current as never;
      });
      readProduct.mockResolvedValue({ pricePaisa: 1000, category: 'Dairy' } as never);
      (writeItems as any).mockImplementation(async () => {
        if (!failedOnce && (failureMode === 'before-commit' || failureMode === 'read-failure')) {
          failedOnce = true;
          throw new Error('write failed before commit');
        }
        current = {
          ...current,
          items: [{
            productId: failureMode === 'different-target' ? 'other-target' : toProductId,
            quantity: 2, unitPricePaisa: 1000, substituteOfProductId: fromProductId,
          }],
        } as never;
        if (!failedOnce && (failureMode === 'lost-commit-ack' || failureMode === 'different-target')) {
          failedOnce = true;
          throw new Error('write commit acknowledgement lost');
        }
        return { count: 1 };
      });
      const run = () => substituteOrderItem(
        orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' },
        { reserveLines, releaseLines },
      );
      try {
        if (failureMode === 'before-commit') {
          await expect(run()).rejects.toThrow('write failed before commit');
          expect({ originalHard, replacementHard }).toEqual({ originalHard: 2, replacementHard: 2 });
          expect(releaseLines).not.toHaveBeenCalled();
          await expect(run()).resolves.toMatchObject({ items: [{ productId: toProductId }] });
        } else if (failureMode === 'lost-commit-ack') {
          await expect(run()).resolves.toMatchObject({ items: [{ productId: toProductId }] });
        } else {
          if (failureMode === 'release-false') {
            await expect(run()).rejects.toMatchObject({ details: { code: 'STOCK_SUBSTITUTION_RELEASE_RECOVERY_FAILED' } });
          } else {
            await expect(run()).rejects.toThrow();
            expect(releaseLines).not.toHaveBeenCalled();
          }
          // Unknown or incomplete effects are deliberately retained for
          // reconciliation, not reported as a completed substitution.
          expect({ originalHard, replacementHard }).toEqual({ originalHard: 2, replacementHard: 2 });
        }
        if (failureMode === 'before-commit' || failureMode === 'lost-commit-ack') {
          expect(failedOnce).toBe(true);
          expect((current as any).items[0]?.productId).toBe(toProductId);
          expect({ originalHard, replacementHard }).toEqual({ originalHard: 0, replacementHard: 2 });
          expect(journal.size).toBe(2);
        }
        expect(releaseLines.mock.calls.some((call) => call[3]?.endsWith(':rollback'))).toBe(false);
      } finally {
        readOrder.mockReset();
        readProduct.mockReset();
        writeItems.mockReset();
      }
    },
  );

  it.each(['PACKED', 'CANCELLED', 'picker-changed', 'store-changed', 'buyer-changed', 'quantity-changed', 'price-changed', 'line-id-changed', 'zero-count'] as const)(
    'rejects stale substitution after reservation: %s',
    async (mode) => {
      const initial = { ...pickingOrder(), items: [{ id: 'line-1', productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }] } as never;
      const fresh = { ...pickingOrder(), items: [{ id: mode === 'line-id-changed' ? 'line-2' : 'line-1', productId: fromProductId,
        quantity: mode === 'quantity-changed' ? 3 : 2, unitPricePaisa: mode === 'price-changed' ? 999 : 1000 }],
        status: mode === 'PACKED' || mode === 'CANCELLED' ? mode : 'PICKING',
        pickerId: mode === 'picker-changed' ? 'picker-2' : 'picker-1',
        storeId: mode === 'store-changed' ? 'other-store' : storeId,
        buyerId: mode === 'buyer-changed' ? 'other-buyer' : buyerId,
      } as never;
      vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(initial).mockResolvedValueOnce(fresh).mockResolvedValueOnce(fresh);
      vi.mocked(prisma.product.findFirst).mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' } as never)
        .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' } as never);
      vi.mocked(prisma.orderItem.updateMany).mockResolvedValue({ count: 0 } as never);
      const reserveLines = vi.fn().mockResolvedValue(true);
      const releaseLines = vi.fn().mockResolvedValue(true);
      await expect(substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, {
        reserveLines, releaseLines,
      })).rejects.toMatchObject({ statusCode: 409, details: { code: 'STALE_ORDER_VERSION' } });
      expect(reserveLines).toHaveBeenCalledOnce();
      expect(releaseLines).not.toHaveBeenCalled();
      if (mode === 'zero-count') expect(prisma.orderItem.updateMany).toHaveBeenCalledOnce();
      else expect(prisma.orderItem.updateMany).not.toHaveBeenCalled();
    },
  );

  it('rejects same-SKU substitution before moving inventory', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder() as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    await expect(substituteOrderItem(orderId, fromProductId, fromProductId, { storeId, sub: 'picker-1' }, {
      reserveLines,
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(reserveLines).not.toHaveBeenCalled();
    expect(prisma.orderItem.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a same-store picker who did not claim this order', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
      ...pickingOrder(),
      pickerId: 'picker-2',
    } as never);
    const reserveLines = vi.fn().mockResolvedValue(true);
    await expect(
      substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, { reserveLines }),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'ORDER_LOCKED' } });
    expect(reserveLines).not.toHaveBeenCalled();
    expect(prisma.product.findFirst).not.toHaveBeenCalled();
  });

  it('rejects outside PICKING', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
      ...pickingOrder(),
      status: 'PACKED',
    } as never);
    await expect(
      substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'NOT_PICKING' } });
  });

  it('rejects unknown item', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder() as never);
    await expect(
      substituteOrderItem(orderId, crypto.randomUUID(), toProductId, { storeId, sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects picker from another store (audit M1)', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder() as never);
    await expect(
      substituteOrderItem(orderId, fromProductId, toProductId, { storeId: 'other-store', sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects claim-less picker (audit M1)', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder() as never);
    await expect(
      substituteOrderItem(orderId, fromProductId, toProductId, {}, {}),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects re-substitution', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
      ...pickingOrder(),
      items: [
        {
          productId: fromProductId,
          quantity: 2,
          unitPricePaisa: 1000,
          substituteOfProductId: 'older',
        },
      ],
    } as never);
    await expect(
      substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'ALREADY_SUBSTITUTED' } });
  });

  it('rejects category mismatch', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder() as never);
    vi.mocked(prisma.product.findFirst)
      .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' } as never)
      .mockResolvedValueOnce({ pricePaisa: 900, category: 'Snacks' } as never);
    await expect(
      substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'CATEGORY_MISMATCH' } });
  });

  it('rejects above price multiplier', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder() as never);
    vi.mocked(prisma.product.findFirst)
      .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' } as never)
      .mockResolvedValueOnce({
        pricePaisa: Math.floor(1000 * SUBSTITUTE_PRICE_MULTIPLIER) + 1,
        category: 'Dairy',
      } as never);
    await expect(
      substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'SUBSTITUTE_TOO_EXPENSIVE' } });
  });

  it('rejects when substitute out of stock', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(pickingOrder() as never);
    vi.mocked(prisma.product.findFirst)
      .mockResolvedValueOnce({ pricePaisa: 1000, category: 'Dairy' } as never)
      .mockResolvedValueOnce({ pricePaisa: 800, category: 'Dairy' } as never);
    const reserveLines = vi.fn().mockResolvedValue(false);
    await expect(
      substituteOrderItem(orderId, fromProductId, toProductId, { storeId, sub: 'picker-1' }, { reserveLines }),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'SUBSTITUTE_OUT_OF_STOCK' } });
  });
});

describe('requestReturn / completeReturn', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const orderId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
  });

  it('buyer can request return within window', async () => {
    const deliveredAt = new Date();
    const deliveredRow = {
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: deliveredAt,
      updatedAt: deliveredAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValue({ ...deliveredRow, status: 'RETURN_REQUESTED' } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      ...deliveredRow,
      status: 'RETURN_REQUESTED',
    } as never);

    const out = await requestReturn(
      orderId,
      buyerId,
      'spoiled',
      {},
      new Date(deliveredAt.getTime() + 60_000),
      { code: 'QUALITY' },
    );
    expect(out.status).toBe('RETURN_REQUESTED');
    expect(out.reason).toBe('spoiled');
    expect(out.returnCode).toBe('QUALITY');
    expect(out.returnWindowMsRemaining).toBeLessThanOrEqual(RETURN_WINDOW_MS);

    // Stage 32: timeline retains return meta
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      ...deliveredRow,
      status: 'RETURN_REQUESTED',
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.returnReason).toBe('spoiled');
    expect(tl.returnCode).toBe('QUALITY');
  });

  it('rejects return after window', async () => {
    const deliveredAt = new Date(Date.now() - RETURN_WINDOW_MS - 1000);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: deliveredAt,
      updatedAt: deliveredAt,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt } as never);
    await expect(requestReturn(orderId, buyerId, undefined)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'RETURN_WINDOW_EXPIRED' },
    });
  });

  it('completeReturn restocks from RETURN_REQUESTED', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'RETURN_REQUESTED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 2, unitPricePaisa: 2250 }],
    };
    const returned = { ...row, status: 'RETURNED' };
    vi.mocked(prisma.order.findUnique).mockReset();
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(returned as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue(returned as never);
    const restockLines = vi.fn().mockResolvedValue(true);
    const out = await completeReturn(orderId, 'ops', { restockLines });
    expect(out.status).toBe('RETURNED');
    expect(out.refund).toBeNull();
    expect(restockLines).toHaveBeenCalledWith(storeId, [{ productId, quantity: 2 }], undefined, expect.stringContaining(':RETURNED:restock'));
  });

  it('completeReturn captures auto-refund', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'RETURN_REQUESTED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    const returned = { ...row, status: 'RETURNED' };
    vi.mocked(prisma.order.findUnique).mockReset();
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(returned as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue(returned as never);
    const onReturnCompleted = vi.fn().mockResolvedValue({
      paymentId: 'pay-1',
      paymentStatus: 'REFUNDED',
      amountPaisa: 4500,
    });
    const out = await completeReturn(orderId, 'ops', {
      restockLines: vi.fn().mockResolvedValue(true),
      onReturnCompleted,
    });
    expect(out.refund).toEqual({
      paymentId: 'pay-1',
      paymentStatus: 'REFUNDED',
      amountPaisa: 4500,
    });
    expect(onReturnCompleted).toHaveBeenCalledWith(orderId, 'ops', undefined);
  });

  it('requestReturn stores buyer evidence URLs and surfaces them', async () => {
    const deliveredAt = new Date();
    const deliveredRow = {
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: deliveredAt,
      updatedAt: deliveredAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockReset()
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValue({ ...deliveredRow, status: 'RETURN_REQUESTED' } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      ...deliveredRow,
      status: 'RETURN_REQUESTED',
    } as never);

    const evidence = ['https://img.example.com/1.jpg', 'https://img.example.com/2.jpg'];
    const out = await requestReturn(
      orderId,
      buyerId,
      'leak',
      {},
      new Date(deliveredAt.getTime() + 60_000),
      { code: 'DAMAGED', evidence },
    );
    expect(out.status).toBe('RETURN_REQUESTED');
    expect(out.evidence).toEqual(evidence);
    expect(out.returnCode).toBe('DAMAGED');

    // timeline surfaces evidence
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      ...deliveredRow,
      status: 'RETURN_REQUESTED',
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.returnEvidence).toEqual(evidence);
  });

  it('caps buyer evidence at MAX_RETURN_EVIDENCE_COUNT (4), dropping extras', async () => {
    const deliveredAt = new Date();
    const deliveredRow = {
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: deliveredAt,
      updatedAt: deliveredAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockReset()
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValueOnce(deliveredRow as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      ...deliveredRow,
      status: 'RETURN_REQUESTED',
    } as never);

    const urls = Array.from({ length: 6 }, (_, i) => `https://img.example.com/${i + 1}.jpg`);
    const out = await requestReturn(orderId, buyerId, undefined, {}, new Date(deliveredAt.getTime() + 60_000), {
      evidence: urls,
    });
    expect(out.evidence).toHaveLength(4);
    expect(out.evidence).toEqual(urls.slice(0, 4));
  });

  it('requestReturn schema: evidence requires a reason code or reason text', () => {
    expect(requestReturnSchema.safeParse({ evidence: ['https://img.example.com/1.jpg'] }).success)
      .toBe(false);
    expect(
      requestReturnSchema.safeParse({ evidence: ['https://img.example.com/1.jpg'], code: 'DAMAGED' })
        .success,
    ).toBe(true);
    expect(
      requestReturnSchema.safeParse({ evidence: ['https://img.example.com/1.jpg'], reason: 'leak' })
        .success,
    ).toBe(true);
    expect(requestReturnSchema.safeParse({}).success).toBe(true);
  });

  it('requestReturn schema: optional photoUrl ≤ 500 chars', () => {
    expect(
      requestReturnSchema.safeParse({ photoUrl: 'https://cdn.faltu.app/images/abc' }).success,
    ).toBe(true);
    expect(requestReturnSchema.safeParse({ photoUrl: '' }).success).toBe(true);
    expect(requestReturnSchema.safeParse({ photoUrl: 'x'.repeat(501) }).success).toBe(false);
    expect(requestReturnSchema.safeParse({ photoUrl: 'x'.repeat(500) }).success).toBe(true);
  });

  it('requestReturn stores photoUrl as leading evidence entry', async () => {
    const deliveredAt = new Date();
    const deliveredRow = {
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: deliveredAt,
      updatedAt: deliveredAt,
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockReset()
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValueOnce(deliveredRow as never)
      .mockResolvedValueOnce(deliveredRow as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({
      ...deliveredRow,
      status: 'RETURN_REQUESTED',
    } as never);

    const out = await requestReturn(
      orderId,
      buyerId,
      undefined,
      {},
      new Date(deliveredAt.getTime() + 60_000),
      { photoUrl: 'https://cdn.faltu.app/images/abc' },
    );
    expect(out.evidence).toEqual(['https://cdn.faltu.app/images/abc']);
  });

  it('completeReturn skips refund when auto_refund_on_return off', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'RETURN_REQUESTED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    const returned = { ...row, status: 'RETURNED' };
    vi.mocked(prisma.order.findUnique).mockReset();
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(returned as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue(returned as never);
    const onReturnCompleted = vi.fn();
    const out = await completeReturn(orderId, 'ops', {
      restockLines: vi.fn().mockResolvedValue(true),
      onReturnCompleted,
      isFeatureEnabled: async (k) => k !== 'auto_refund_on_return',
    });
    expect(out.refund).toBeNull();
    expect(onReturnCompleted).not.toHaveBeenCalled();
  });

  it('rejects when buyer_returns flag off', async () => {
    await expect(
      requestReturn(orderId, buyerId, undefined, {
        isFeatureEnabled: async (k) => k !== 'buyer_returns',
      }),
    ).rejects.toMatchObject({
      details: { code: 'FEATURE_DISABLED', flag: 'buyer_returns' },
    });
  });
});

describe('cancelOrder', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const orderId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
  });

  it('cancels and captures refund', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never) // cancelOrder load
      .mockResolvedValueOnce(row as never) // transitionOrder load
      .mockResolvedValueOnce(row as never) // update tx current
      .mockResolvedValue({ ...row, status: 'REFUNDED' } as never); // final re-fetches
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    const releaseLines = vi.fn().mockResolvedValue(true);
    const onOrderCancelled = vi.fn().mockResolvedValue({
      paymentId: 'pay-c',
      paymentStatus: 'REFUNDED',
      amountPaisa: 4500,
    });
    const out = await cancelOrder(
      orderId,
      buyerId,
      { releaseLines, onOrderCancelled },
      { refundAuthorization: { actorRole: 'support', caseId: 'support-case-1' } },
    );
    expect(out.status).toBe('REFUNDED');
    expect(out.refund?.paymentId).toBe('pay-c');
    expect(out.cancelReason).toBeNull();
    expect(out.cancelCode).toBeNull();
    expect(releaseLines).toHaveBeenCalled();
    expect(onOrderCancelled).toHaveBeenCalledWith(orderId, buyerId, {
      actorRole: 'support',
      caseId: 'support-case-1',
    });
  });

  it('saves Stage 29 cancel reason + Stage 31 code', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    };
    const cancelled = { ...row, status: 'CANCELLED' };
    // Matches existing cancel test mock depth + timeline findUnique
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never) // cancelOrder load
      .mockResolvedValueOnce(row as never) // transitionOrder load
      .mockResolvedValueOnce(row as never) // update tx current
      .mockResolvedValueOnce(cancelled as never) // final re-fetch
      .mockResolvedValueOnce(cancelled as never) // COD reconciliation re-read
      .mockResolvedValueOnce(cancelled as never); // timeline
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue(cancelled as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);

    const out = await cancelOrder(
      orderId,
      buyerId,
      { isFeatureEnabled: async (k) => k !== 'auto_refund_on_cancel' },
      { reason: '  found better deal  ', code: 'FOUND_CHEAPER' },
    );
    expect(out.cancelReason).toBe('found better deal');
    expect(out.cancelCode).toBe('FOUND_CHEAPER');
    expect(out.status).toBe('CANCELLED');
    expect(prisma.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          toStatus: 'CANCELLED',
          note: expect.stringContaining('found better deal'),
        }),
      }),
    );

    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.cancelReason).toBe('found better deal');
    expect(tl.cancelCode).toBe('FOUND_CHEAPER');
  });

  it('code alone yields label as cancelReason', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    };
    const cancelled = { ...row, status: 'CANCELLED' };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValue(cancelled as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue(cancelled as never);

    const out = await cancelOrder(
      orderId,
      buyerId,
      { isFeatureEnabled: async (k) => k !== 'auto_refund_on_cancel' },
      { code: 'CHANGED_MIND' },
    );
    expect(out.cancelCode).toBe('CHANGED_MIND');
    expect(out.cancelReason).toBe('Changed mind');
  });

  it('rejects invalid cancel code', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    };
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    await expect(
      cancelOrder(orderId, buyerId, {}, { code: 'NOPE' }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('skips refund when auto_refund_on_cancel off', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    const onOrderCancelled = vi.fn();
    const out = await cancelOrder(orderId, buyerId, {
      releaseLines: vi.fn().mockResolvedValue(true),
      onOrderCancelled,
      isFeatureEnabled: async (k) => k !== 'auto_refund_on_cancel',
    });
    expect(out.status).toBe('CANCELLED');
    expect(out.refund).toBeNull();
    expect(onOrderCancelled).not.toHaveBeenCalled();
  });

  it('keeps cancellation success when refund is pending', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never) // cancelOrder load
      .mockResolvedValueOnce(row as never) // transitionOrder load
      .mockResolvedValueOnce(row as never) // update tx current
      .mockResolvedValue({ ...row, status: 'CANCELLED' } as never); // final re-fetches
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    const onOrderCancelled = vi.fn().mockResolvedValue({
      paymentId: 'pay-p',
      paymentStatus: 'CONFIRMED',
      amountPaisa: 4500,
      ledgerStatus: 'PENDING',
    });
    const out = await cancelOrder(orderId, buyerId, {
      releaseLines: vi.fn().mockResolvedValue(true),
      onOrderCancelled,
    });
    expect(out.status).toBe('CANCELLED');
    expect(out.refund?.paymentId).toBe('pay-p');
    expect(out.refund?.ledgerStatus).toBe('PENDING');
    expect(out.refund?.paymentStatus).toBe('CONFIRMED');
  });

  it('keeps cancellation success when refund failed', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    const onOrderCancelled = vi.fn().mockResolvedValue({
      paymentId: 'pay-f',
      paymentStatus: 'CONFIRMED',
      amountPaisa: 4500,
      ledgerStatus: 'FAILED',
    });
    const out = await cancelOrder(orderId, buyerId, {
      releaseLines: vi.fn().mockResolvedValue(true),
      onOrderCancelled,
    });
    expect(out.status).toBe('CANCELLED');
    expect(out.refund?.ledgerStatus).toBe('FAILED');
  });

  it('reports unknown refund when hook throws', async () => {
    const row = {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }],
    };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    const onOrderCancelled = vi.fn().mockRejectedValue(new Error('REFUND_FAILED'));
    const out = await cancelOrder(orderId, buyerId, {
      releaseLines: vi.fn().mockResolvedValue(true),
      onOrderCancelled,
    });
    expect(out.status).toBe('CANCELLED');
    expect(out.refund).toBeNull();
  });

  it('rejects cancel from DELIVERED', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    await expect(cancelOrder(orderId, buyerId)).rejects.toMatchObject({
      details: { code: 'CANCEL_INVALID_STATUS' },
    });
  });
});

describe('advanceToSettled / settleOrder', () => {
  const storeId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const orderId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
  });

  it('RETURNED → SETTLEMENT_PENDING → SETTLED', async () => {
    const base = {
      id: orderId,
      buyerId,
      storeId,
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    };
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce({ ...base, status: 'RETURNED' } as never) // advance load
      .mockResolvedValueOnce({ ...base, status: 'RETURNED' } as never) // transition RETURNED
      .mockResolvedValueOnce({ ...base, status: 'RETURNED' } as never) // tx current
      .mockResolvedValueOnce({ ...base, status: 'SETTLEMENT_PENDING' } as never) // after first step re-find
      .mockResolvedValueOnce({ ...base, status: 'SETTLEMENT_PENDING' } as never) // transition SP
      .mockResolvedValueOnce({ ...base, status: 'SETTLEMENT_PENDING' } as never); // tx current
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update)
      .mockResolvedValueOnce({ ...base, status: 'SETTLEMENT_PENDING' } as never)
      .mockResolvedValueOnce({ ...base, status: 'SETTLED' } as never);

    const out = await advanceToSettled(orderId, 'ops');
    expect(out?.status).toBe('SETTLED');
  });

  it('settleOrder rejects from DELIVERED', async () => {
    vi.mocked(prisma.order.findUnique).mockReset();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    await expect(settleOrder(orderId, 'ops')).rejects.toMatchObject({
      details: { code: 'SETTLE_INVALID_STATUS' },
    });
  });

  it('idempotent when already SETTLED', async () => {
    vi.mocked(prisma.order.findUnique).mockReset();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'SETTLED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    const out = await advanceToSettled(orderId, 'ops');
    expect(out?.status).toBe('SETTLED');
  });
});

describe('estimateEtaMinutes / orderPhase', () => {
  it('ETA decreases toward delivery; null when terminal', () => {
    expect(estimateEtaMinutes('PAYMENT_CONFIRMED', 10)).toBe(18);
    expect(estimateEtaMinutes('PACKED', 10)).toBe(10);
    expect(estimateEtaMinutes('IN_TRANSIT', 10)).toBe(5);
    expect(estimateEtaMinutes('DELIVERED', 10)).toBeNull();
    expect(estimateEtaMinutes('SETTLED', 10)).toBeNull();
  });

  it('phase labels', () => {
    expect(orderPhase('PICKING')).toBe('preparing');
    expect(orderPhase('IN_TRANSIT')).toBe('out_for_delivery');
    expect(orderPhase('DELIVERED')).toBe('delivered');
    expect(orderPhase('RETURN_REQUESTED')).toBe('return');
  });
});

describe('getOrderTimeline', () => {
  const storeId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const orderId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    clearMemoryRatings();
    clearMemoryNotes();
  });

  it('returns events and action flags for buyer', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([
      {
        id: 'ev1',
        orderId,
        fromStatus: 'IN_TRANSIT',
        toStatus: 'DELIVERED',
        actorId: 'rider',
        createdAt: now,
      },
    ] as never);

    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.status).toBe('DELIVERED');
    expect(tl.events).toHaveLength(1);
    expect(tl.actions.canReturn).toBe(true);
    expect(tl.actions.canCancel).toBe(false);
    expect(tl.actions.canCompleteReturn).toBe(false);
    expect(tl.actions.canSettle).toBe(false);
    expect(tl.actions.canRate).toBe(true);
    expect(tl.actions.canDeleteRating).toBe(false);
    expect(tl.actions.canEditRating).toBe(false);
    expect(tl.actions.canEditNote).toBe(false);
    expect(tl.rating).toBeNull();
    expect(tl.deliveryNote).toBeNull();
    expect(tl.deliveryNoteCode).toBeNull();
    expect(tl.tipExtraPaisa).toBeNull();
    expect(tl.actions.canAddTip).toBe(true);
    expect(tl.actions.canEditTip).toBe(false);
    expect(tl.actions.canDeleteTip).toBe(false);
    expect(tl.cancelReason).toBeNull();
    expect(tl.cancelCode).toBeNull();
    expect(tl.returnReason).toBeNull();
    expect(tl.returnCode).toBeNull();
    expect(tl.etaMinutes).toBeNull();
    expect(tl.phase).toBe('delivered');
    expect(tl.riderFix).toBeNull();
  });

  it('riderFix is null when status is not tracking', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PACKED',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const getRiderFix = vi.fn();
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' }, { getRiderFix });
    expect(tl.riderFix).toBeNull();
    expect(getRiderFix).not.toHaveBeenCalled();
  });

  it('riderFix returns fix during IN_TRANSIT', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'IN_TRANSIT',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const fix = { lat: 28.46, lng: 77.03, updatedAt: now.toISOString() };
    const getRiderFix = vi.fn().mockResolvedValue(fix);
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' }, { getRiderFix });
    expect(tl.riderFix).toEqual(fix);
    expect(getRiderFix).toHaveBeenCalledWith(orderId);
  });

  it('riderFix is null when getRiderFix returns null', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'ASSIGNED',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const getRiderFix = vi.fn().mockResolvedValue(null);
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' }, { getRiderFix });
    expect(tl.riderFix).toBeNull();
  });

  it('riderFix is null when getRiderFix throws', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PICKED_UP',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const getRiderFix = vi.fn().mockRejectedValue(new Error('redis down'));
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' }, { getRiderFix });
    expect(tl.riderFix).toBeNull();
  });

  it('Stage 40: post-delivery tip add-on', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const tip = await addOrderTipExtra(orderId, buyerId, 1500);
    expect(tip.tipExtraPaisa).toBe(1500);
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.tipExtraPaisa).toBe(1500);
    expect(tl.actions.canAddTip).toBe(false);
    expect(tl.actions.canEditTip).toBe(true);
    expect(tl.actions.canDeleteTip).toBe(true);
    await expect(addOrderTipExtra(orderId, buyerId, 500)).rejects.toMatchObject({
      statusCode: 409,
    });
    // Stage 55: edit tip
    const edited = await updateOrderTipExtra(orderId, buyerId, 2000);
    expect(edited.tipExtraPaisa).toBe(2000);
    expect((await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' })).tipExtraPaisa).toBe(
      2000,
    );
    // Stage 56: delete tip
    const removed = await deleteOrderTipExtra(orderId, buyerId);
    expect(removed.deleted).toBe(true);
    const afterDel = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(afterDel.tipExtraPaisa).toBeNull();
    expect(afterDel.actions.canAddTip).toBe(true);
    expect(afterDel.actions.canDeleteTip).toBe(false);
  });

  it('includes ETA for in-progress order with SLA hook', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'IN_TRANSIT',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
    const tl = await getOrderTimeline(
      orderId,
      { sub: buyerId, role: 'buyer' },
      { getSlaMinutes: async () => 12 },
    );
    expect(tl.phase).toBe('out_for_delivery');
    expect(tl.etaMinutes).toBe(6);
    expect(tl.etaMin).toBe(6);
    expect(tl.etaMax).toBe(7); // in-transit: point + 1min pad
  });

  it('partner can complete return when RETURN_REQUESTED', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'RETURN_REQUESTED',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);

    const tl = await getOrderTimeline(orderId, {
      sub: 'partner-1',
      role: 'partner',
      storeId,
    });
    expect(tl.actions.canCompleteReturn).toBe(true);
    expect(tl.actions.canSettle).toBe(false);
  });

  it('support can settle RETURNED', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'RETURNED',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);

    const tl = await getOrderTimeline(orderId, { sub: 's1', role: 'support' });
    expect(tl.actions.canSettle).toBe(true);
    expect(tl.actions.canCompleteReturn).toBe(false);
    expect(tl.actions.canRate).toBe(false);
  });
});

describe('rateOrder (Stage 17)', () => {
  const storeId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const orderId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    clearMemoryRatings();
  });

  function mockDelivered() {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findMany).mockResolvedValue([] as never);
  }

  it('saves 1–5 stars for buyer on DELIVERED', async () => {
    mockDelivered();
    const rating = await rateOrder(orderId, buyerId, {
      stars: 5,
      comment: 'Great!',
    });
    expect(rating.stars).toBe(5);
    expect(rating.comment).toBe('Great!');
    expect(rating.orderId).toBe(orderId);
    expect(rating.buyerId).toBe(buyerId);

    const got = await getOrderRating(orderId, { sub: buyerId, role: 'buyer' });
    expect(got?.stars).toBe(5);

    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.rating?.stars).toBe(5);
    expect(tl.actions.canRate).toBe(false);

    // Stage 18: store aggregate
    const storeAgg = await readStoreRating(storeId);
    expect(storeAgg?.count).toBe(1);
    expect(storeAgg?.average).toBe(5);
  });

  it('updates store average across ratings', async () => {
    mockDelivered();
    await rateOrder(orderId, buyerId, { stars: 4 });
    const orderId2 = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId2,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    await rateOrder(orderId2, buyerId, { stars: 2 });
    const storeAgg = await readStoreRating(storeId);
    expect(storeAgg?.count).toBe(2);
    expect(storeAgg?.average).toBe(3); // (4+2)/2
    expect(storeAgg?.sum).toBe(6);
  });

  it('rejects double rate', async () => {
    mockDelivered();
    await rateOrder(orderId, buyerId, { stars: 4 });
    await expect(rateOrder(orderId, buyerId, { stars: 3 })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('Stage 51: updateOrderRating changes stars and store average', async () => {
    mockDelivered();
    await rateOrder(orderId, buyerId, { stars: 5, comment: 'ok' });
    expect((await readStoreRating(storeId))?.average).toBe(5);
    const updated = await updateOrderRating(orderId, buyerId, {
      stars: 3,
      comment: 'meh',
    });
    expect(updated.stars).toBe(3);
    expect(updated.comment).toBe('meh');
    expect(updated.updatedAt).toBeTruthy();
    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.actions.canEditRating).toBe(true);
    expect(tl.rating?.stars).toBe(3);
    // reverse 5 + apply 3 → average 3, count still 1
    const storeAgg = await readStoreRating(storeId);
    expect(storeAgg?.count).toBe(1);
    expect(storeAgg?.average).toBe(3);
  });

  it('rejects non-owner', async () => {
    mockDelivered();
    await expect(
      rateOrder(orderId, crypto.randomUUID(), { stars: 5 }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects invalid stars', async () => {
    mockDelivered();
    await expect(rateOrder(orderId, buyerId, { stars: 0 })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(rateOrder(orderId, buyerId, { stars: 6 })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('rejects pre-delivery status', async () => {
    const now = new Date();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'IN_TRANSIT',
      totalPaisa: 4500,
      createdAt: now,
      updatedAt: now,
      items: [],
    } as never);
    await expect(rateOrder(orderId, buyerId, { stars: 5 })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('Stage 37: deletes rating and reverses store aggregate', async () => {
    mockDelivered();
    await rateOrder(orderId, buyerId, { stars: 5, comment: 'ok' });
    expect((await readStoreRating(storeId))?.count).toBe(1);

    const del = await deleteOrderRating(orderId, buyerId);
    expect(del).toEqual({ deleted: true, orderId });

    const got = await getOrderRating(orderId, { sub: buyerId, role: 'buyer' });
    expect(got).toBeNull();
    const storeAgg = await readStoreRating(storeId);
    expect(storeAgg == null || storeAgg.count === 0).toBe(true);

    const tl = await getOrderTimeline(orderId, { sub: buyerId, role: 'buyer' });
    expect(tl.actions.canRate).toBe(true);
    expect(tl.actions.canDeleteRating).toBe(false);
    expect(tl.rating).toBeNull();

    // re-rate allowed
    const again = await rateOrder(orderId, buyerId, { stars: 4 });
    expect(again.stars).toBe(4);
  });

  it('getOrder attaches live return window on DELIVERED', async () => {
    const deliveredAt = new Date(Date.now() - 60_000);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'DELIVERED',
      totalPaisa: 4500,
      createdAt: deliveredAt,
      updatedAt: deliveredAt,
      items: [],
    } as never);
    vi.mocked(prisma.orderEvent.findFirst).mockResolvedValue({ createdAt: deliveredAt } as never);
    const got = await getOrder(orderId);
    expect(got?.status).toBe('DELIVERED');
    expect(got?.returnWindowMsRemaining).toBeGreaterThan(RETURN_WINDOW_MS - 120_000);
    expect(got?.returnWindowMsRemaining).toBeLessThanOrEqual(RETURN_WINDOW_MS);
    expect(typeof got?.returnExpiresAt).toBe('string');
  });

  it('getOrder omits return window outside DELIVERED', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PACKED',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    } as never);
    const got = await getOrder(orderId);
    expect(got?.status).toBe('PACKED');
    expect(got?.returnWindowMsRemaining).toBeUndefined();
    expect(got?.returnExpiresAt).toBeUndefined();
  });

  it('getOrder surfaces persisted item customizations (kitchen must not lose modifiers)', async () => {
    const pid = crypto.randomUUID();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PICKING',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [
        {
          id: 'oi1',
          productId: pid,
          quantity: 1,
          unitPricePaisa: 4500,
          substituteOfProductId: null,
          customizations: [
            { name: 'Size', value: 'Large' },
            { name: 'Extra cheese', value: 'yes', pricePaisa: 3000 },
            { name: 'bad' }, // malformed → dropped
          ],
        },
      ],
    } as never);
    const got = await getOrder(orderId);
    expect(got?.items[0]?.customizations).toEqual([
      { name: 'Size', value: 'Large' },
      { name: 'Extra cheese', value: 'yes', pricePaisa: 3000 },
    ]);
  });

  it('getOrder maps a null customizations column to null', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PICKING',
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ id: 'oi1', productId: crypto.randomUUID(), quantity: 1, unitPricePaisa: 4500, substituteOfProductId: null, customizations: null }],
    } as never);
    const got = await getOrder(orderId);
    expect(got?.items[0]?.customizations).toBeNull();
  });
});

describe('rankCandidates', () => {
  it('prefers nearer price when no cohort stats', () => {
    const ranked = rankCandidates(
      [
        { productId: 'far', pricePaisa: 1900, category: 'Dairy' },
        { productId: 'near', pricePaisa: 1050, category: 'Dairy' },
      ],
      1000,
      {},
    );
    expect(ranked[0]!.productId).toBe('near');
    expect(ranked[1]!.productId).toBe('far');
  });

  it('boosts candidates with proven acceptance', () => {
    const ranked = rankCandidates(
      [
        { productId: 'near-no-stats', pricePaisa: 1000, category: 'Dairy' },
        { productId: 'far-loved', pricePaisa: 1100, category: 'Dairy' },
      ],
      1000,
      { 'far-loved': { offered: 10, accepted: 10 } },
    );
    expect(ranked[0]!.productId).toBe('far-loved');
    expect(ranked[0]!.acceptanceRate).toBe(1);
  });
});

describe('suggestSubstituteCandidates', () => {
  const storeId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  const fromProductId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      buyerId,
      storeId,
      status: 'PICKING',
      pickerId: 'picker-1',
      totalPaisa: 10_000,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }],
    } as never);
    vi.mocked(prisma.product.findFirst).mockResolvedValue({
      productId: fromProductId,
      pricePaisa: 1000,
      category: 'Dairy',
    } as never);
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      { id: 'c1', pricePaisa: 1050, category: 'Dairy' },
      { id: 'c2', pricePaisa: 1300, category: 'Dairy' },
    ] as never);
  });

  it('ranks candidates and records offered', async () => {
    const kv = memPairStatsKv();
    const ranked = await suggestSubstituteCandidates(orderId, fromProductId, { storeId, sub: 'picker-1' }, {
      pairStatsKv: kv,
      isFeatureEnabled: async () => true,
      ratingKv: undefined,
    });
    expect(ranked).toHaveLength(2);
    expect(ranked[0]!.productId).toBe('c1');
    expect(kv.stats.get(fromProductId)?.['c1']).toMatchObject({ offered: 1 });
  });

  it('does not disclose candidates to a different picker in the same store', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
      id: orderId,
      buyerId,
      storeId,
      status: 'PICKING',
      pickerId: 'picker-2',
      totalPaisa: 10_000,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }],
    } as never);
    await expect(
      suggestSubstituteCandidates(orderId, fromProductId, { storeId, sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'ORDER_LOCKED' } });
    expect(prisma.product.findFirst).not.toHaveBeenCalled();
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });

  it('rejects when order not PICKING', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 10_000,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [{ productId: fromProductId, quantity: 2, unitPricePaisa: 1000 }],
    } as never);
    await expect(
      suggestSubstituteCandidates(orderId, fromProductId, { storeId, sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'NOT_PICKING' } });
  });

  it('rejects picker from another store (audit M1)', async () => {
    await expect(
      suggestSubstituteCandidates(orderId, fromProductId, { storeId: 'other-store', sub: 'picker-1' }, {}),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('dietaryRerank', () => {
  const base = (over: Partial<{ productId: string; pricePaisa: number; name: string; acceptanceRate: number; score: number }> = {}) => ({
    productId: 'x',
    pricePaisa: 1000,
    name: 'Milk 1L',
    category: null,
    acceptanceRate: 0,
    score: 0.5,
    ...over,
  });

  it('vegOnly buyer demotes non-veg candidates', () => {
    const veg = base({ productId: 'veg', name: 'Paneer 200g' });
    const chicken = base({ productId: 'chicken', name: 'Chicken 500g' });
    const ranked = dietaryRerank([chicken, veg], { pricePaisa: 1000, name: 'Milk 1L' }, { vegOnly: true });
    expect(ranked[0]!.productId).toBe('veg');
  });

  it('veg original demotes non-veg substitute', () => {
    const chicken = base({ productId: 'chicken', name: 'Chicken 500g' });
    const paneer = base({ productId: 'paneer', name: 'Paneer 200g' });
    const ranked = dietaryRerank([chicken, paneer], { pricePaisa: 1000, name: 'Paneer 200g' });
    expect(ranked[0]!.productId).toBe('paneer');
  });

  it('price comfort band boosts affordable candidates', () => {
    const within = base({ productId: 'a', pricePaisa: 1100 });
    const beyond = base({ productId: 'b', pricePaisa: 1500 }); // > 25% band
    const ranked = dietaryRerank([beyond, within], { pricePaisa: 1000 });
    expect(ranked[0]!.productId).toBe('a');
  });

  it('vegFit classification', () => {
    expect(vegFit('Chicken Biryani')).toBe('nonveg');
    expect(vegFit('Paneer Tikka')).toBe('veg');
    expect(vegFit('Gadget')).toBe('unknown');
  });
});

describe('llmRankReorder', () => {
  const base = (productId: string, score: number) => ({
    productId,
    pricePaisa: 1000,
    category: null,
    name: productId,
    acceptanceRate: 0,
    score,
  });

  it('moves LLM picks to front, keeps rest in deterministic order', () => {
    const ranked = [base('p1', 0.9), base('p2', 0.8), base('p3', 0.7)];
    const out = llmRankReorder('["p3","p1"]', ranked);
    expect(out.map((c) => c.productId)).toEqual(['p3', 'p1', 'p2']);
  });

  it('unknown ids are ignored, rest keeps order', () => {
    const ranked = [base('p1', 0.9), base('p2', 0.8)];
    expect(llmRankReorder('["p9"]', ranked).map((c) => c.productId)).toEqual(['p1', 'p2']);
  });

  it('empty array = reject all (deterministic fallback applies downstream)', () => {
    const ranked = [base('p1', 0.9)];
    expect(llmRankReorder('[]', ranked).map((c) => c.productId)).toEqual(['p1']);
  });

  it('non-JSON text falls back to original order', () => {
    const ranked = [base('p1', 0.9), base('p2', 0.8)];
    expect(llmRankReorder('I would pick p2', ranked).map((c) => c.productId)).toEqual(['p1', 'p2']);
  });
});

describe('resolveIdempotentOrder (architecture §9.2)', () => {
  const kv = (map: Map<string, string>) => ({
    get: async (key: string) => map.get(key) ?? null,
    setNx: async (key: string, value: string, _ttl: number) => {
      if (map.has(key)) return false;
      map.set(key, value);
      return true;
    },
  });

  it('returns null when key unknown', async () => {
    const store = new Map<string, string>();
    expect(await resolveIdempotentOrder('order-create-0001', kv(store), async () => null, 'buyer-1')).toBeNull();
  });

  it('returns existing order for same buyer', async () => {
    const store = new Map([['order-create-0001', 'order-1']]);
    const got = await resolveIdempotentOrder('order-create-0001', kv(store), async (id) => ({ id, buyerId: 'buyer-1' }), 'buyer-1');
    expect(got?.id).toBe('order-1');
  });

  it('returns null for a different buyer (no cross-user replay)', async () => {
    const store = new Map([['order-create-0001', 'order-1']]);
    const got = await resolveIdempotentOrder('order-create-0001', kv(store), async (id) => ({ id, buyerId: 'buyer-1' }), 'buyer-2');
    expect(got).toBeNull();
  });

  it('returns null when stored order no longer exists', async () => {
    const store = new Map([['order-create-0001', 'order-gone']]);
    const got = await resolveIdempotentOrder('order-create-0001', kv(store), async () => null, 'buyer-1');
    expect(got).toBeNull();
  });
});

/**
 * ETERNAL_SPLIT Mode F — the Zomato partner verbs on Faltu's one machine.
 * Reject / agreed-cancel both land on the existing CANCELLED status; the
 * acceptance sweep is the documented 90s SLA acting on PAYMENT_CONFIRMED.
 */
describe('merchantRejectOrder (ETERNAL_SPLIT Mode F)', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  const actorId = crypto.randomUUID();

  /** Four findUnique reads: cancel load, transition load, tx current, re-fetch. */
  function rowFor(status: string, withProduct = true) {
    return {
      id: orderId,
      buyerId: crypto.randomUUID(),
      storeId,
      status,
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: withProduct ? [{ id: 'oi1', productId, quantity: 1, unitPricePaisa: 4500 }] : [],
    };
  }

  /**
   * Five findUnique reads: the reject's own load, then cancelOrder's load,
   * transition load, tx current and final re-fetch. `Once` only — nothing
   * leaks into the next test.
   */
  function mockCancelChain(status: string, withProduct = true) {
    const row = rowFor(status, withProduct);
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValueOnce(row as never)
      .mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
  });

  it('cancels and hides the named items when a menu store rejects as IOOS', async () => {
    mockCancelChain('STORE_ACCEPTED');
    const markProductsUnlisted = vi.fn().mockResolvedValue(undefined);
    const out = await merchantRejectOrder(
      orderId,
      actorId,
      { isMenuStore: async () => true, markProductsUnlisted },
      { code: 'IOOS', productIds: [productId, productId] },
    );
    expect(out.status).toBe('CANCELLED');
    expect(markProductsUnlisted).toHaveBeenCalledWith(storeId, [productId]);
  });

  it('refuses IOOS on a stocked store and leaves the order alone', async () => {
    // A dark-store out-of-stock is the picker's substitution flow, not a menu hide.
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(rowFor('PAYMENT_CONFIRMED') as never);
    await expect(
      merchantRejectOrder(
        orderId,
        actorId,
        { isMenuStore: async () => false, markProductsUnlisted: vi.fn() },
        { code: 'IOOS', productIds: [productId] },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('refuses IOOS without productIds', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(rowFor('PAYMENT_CONFIRMED') as never);
    await expect(
      merchantRejectOrder(orderId, actorId, { isMenuStore: async () => true }, { code: 'IOOS' }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses IOOS naming a product that is not a line of this order', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(rowFor('PAYMENT_CONFIRMED', false) as never);
    await expect(
      merchantRejectOrder(
        orderId,
        actorId,
        { isMenuStore: async () => true },
        { code: 'IOOS', productIds: [productId] },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('only refuses before the kitchen starts moving', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce(rowFor('PICKING') as never);
    await expect(
      merchantRejectOrder(
        orderId,
        actorId,
        { isMenuStore: async () => true },
        { code: 'TOO_BUSY' },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('records the reason in the cancel note', async () => {
    mockCancelChain('PAYMENT_CONFIRMED');
    await merchantRejectOrder(orderId, actorId, { isMenuStore: async () => true }, { code: 'KITCHEN_CLOSED' });
    expect(prisma.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          toStatus: 'CANCELLED',
          note: 'Merchant rejected: Kitchen closed',
        }),
      }),
    );
  });
});

describe('merchant-agreed cancel (Zomato MAC, Mode F)', () => {
  const storeId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  const actorId = crypto.randomUUID();

  function row(status: string) {
    return {
      id: orderId,
      buyerId: crypto.randomUUID(),
      storeId,
      status,
      totalPaisa: 4500,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
  });

  it('parks the request without touching the order', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row('PICKING') as never);
    const onStatusChange = vi.fn();
    const parked = await requestMerchantCancel(orderId, 'changed my mind', actorId, { onStatusChange });
    expect(parked?.status).toBe('PICKING');
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ note: 'Buyer requested cancellation' }),
      }),
    );
    // Same-status fire: the monolith mirrors ops sockets for open boards.
    expect(onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'PICKING' }), 'PICKING');
  });

  it('confirm performs the real cancel (refund hook included)', async () => {
    await requestMerchantCancel(orderId, 'kitchen is slow', actorId, {});
    const before = row('PICKING');
    // Reads: decide load, cancel load, transition load, tx current, re-fetch.
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(before as never)
      .mockResolvedValueOnce(before as never)
      .mockResolvedValueOnce(before as never)
      .mockResolvedValueOnce(before as never)
      .mockResolvedValue({ ...before, status: 'REFUNDED' } as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    const onOrderCancelled = vi.fn().mockResolvedValue({
      paymentId: 'pay-m',
      paymentStatus: 'REFUNDED',
      amountPaisa: 4500,
    });
    const out = await decideMerchantCancel(orderId, actorId, 'confirm', { onOrderCancelled });
    expect(out).toHaveProperty('status', 'REFUNDED');
    expect(onOrderCancelled).toHaveBeenCalledWith(orderId, actorId, undefined);
    expect(prisma.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ note: 'Merchant agreed cancel: kitchen is slow' }),
      }),
    );
  });

  it('deny leaves the order exactly where it was', async () => {
    await requestMerchantCancel(orderId, '', actorId, {});
    const before = row('PICKING');
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(before as never)
      .mockResolvedValueOnce(before as never);
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
    const onStatusChange = vi.fn();
    const out = await decideMerchantCancel(orderId, actorId, 'deny', { onStatusChange });
    expect(out).toHaveProperty('status', 'PICKING');
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ note: 'Merchant refused the cancellation' }),
      }),
    );
    expect(onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'PICKING' }), 'PICKING');
  });

  it('404s when nothing is parked', async () => {
    await expect(decideMerchantCancel(crypto.randomUUID(), actorId, 'confirm', {})).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('expireUnacceptedOrders (acceptance SLA)', () => {
  const orderId = crypto.randomUUID();
  const storeId = crypto.randomUUID();
  const T0 = Date.UTC(2026, 9, 15, 12, 0, 0);

  function confirmedRow() {
    return {
      id: orderId,
      buyerId: crypto.randomUUID(),
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      createdAt: new Date(T0 - 120_000),
      updatedAt: new Date(T0 - 120_000),
      items: [],
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.orderEvent.create).mockResolvedValue({} as never);
  });

  it('cancels an order no store accepted inside the SLA', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: orderId }] as never);
    const row = confirmedRow();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);

    const expired = await expireUnacceptedOrders({}, );
    expect(expired).toBe(1);
    expect(prisma.order.updateMany).toHaveBeenCalled();
  });

  it('leaves a dark store alone — Mode Q auto-accepts, so nothing is ever unaccepted', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: orderId }] as never);
    const row = confirmedRow();
    // One read for the menu-store probe, then the loop skips the cancel.
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);

    const expired = await expireUnacceptedOrders({ isMenuStore: async () => false });

    expect(expired).toBe(0);
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('still cancels a menu store that never accepted', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: orderId }] as never);
    const row = confirmedRow();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);

    const expired = await expireUnacceptedOrders({ isMenuStore: async () => true });

    expect(expired).toBe(1);
    expect(prisma.order.updateMany).toHaveBeenCalled();
  });

  it('asks for orders older than the cutoff, newest-safe batch first', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([] as never);
    await expireUnacceptedOrders({ now: () => new Date(T0) });
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PAYMENT_CONFIRMED',
          events: { some: { toStatus: 'PAYMENT_CONFIRMED', createdAt: { lt: new Date(T0 - 90_000) } } },
        }),
        take: 50,
      }),
    );
  });

  it('keeps sweeping when one order fails', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: 'a' }, { id: 'b' }] as never);
    const row = confirmedRow();
    let reads = 0;
    vi.mocked(prisma.order.findUnique).mockImplementation((async () => {
      reads += 1;
      // Fifth read is the second order's first load — that one blows up.
      if (reads === 5) throw new Error('gone');
      return row;
    }) as never);
    vi.mocked(prisma.order.update).mockResolvedValue({ ...row, status: 'CANCELLED' } as never);

    const expired = await expireUnacceptedOrders({ now: () => new Date(T0) });
    expect(expired).toBe(1);
  });
});

describe('listOrdersByStore delivery notes', () => {
  const noteRow = (over: Record<string, unknown> = {}) => ({
    id: 'o-note',
    buyerId: 'u1',
    storeId: 'st1',
    status: 'PAYMENT_CONFIRMED',
    totalPaisa: 1000,
    createdAt: new Date('2026-10-16T10:00:00.000Z'),
    updatedAt: new Date('2026-10-16T10:00:00.000Z'),
    items: [],
    ...over,
  });

  beforeEach(() => {
    clearMemoryNotes();
    vi.mocked(prisma.order.findMany).mockReset();
  });

  it('hydrates the live delivery note from the kv store', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([noteRow()] as never);
    const kv = {
      get: vi.fn().mockResolvedValue(JSON.stringify({ note: 'Ring the bell twice', code: 'CALL_ON_ARRIVAL' })),
      set: vi.fn().mockResolvedValue(undefined),
    };
    const out = await listOrdersByStore('st1', {}, { noteKv: kv as never });
    expect(kv.get).toHaveBeenCalledTimes(1);
    expect(out[0]).toMatchObject({
      deliveryNote: 'Ring the bell twice',
      deliveryNoteCode: 'CALL_ON_ARRIVAL',
    });
  });

  it('skips the kv read and serves null for terminal orders', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([noteRow({ status: 'DELIVERED' })] as never);
    const kv = { get: vi.fn(), set: vi.fn() };
    const out = await listOrdersByStore('st1', {}, { noteKv: kv as never });
    expect(kv.get).not.toHaveBeenCalled();
    expect(out[0]).toMatchObject({ deliveryNote: null, deliveryNoteCode: null });
  });

  it('no kv and no note → null without throwing', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([noteRow()] as never);
    const out = await listOrdersByStore('st1');
    expect(out[0]).toMatchObject({ deliveryNote: null, deliveryNoteCode: null });
  });
});

describe('computePickWrite — short-pick reason', () => {
  it('passes an incoming reason through on a short pick', () => {
    expect(computePickWrite(3, 5, 'EXPIRED', null)).toEqual({ pickedQty: 3, reason: 'EXPIRED' });
    expect(computePickWrite(0, 5, 'NOT_STOCKED', null)).toEqual({ pickedQty: 0, reason: 'NOT_STOCKED' });
  });

  it('clamps an over-pick to the full quantity and clears the reason', () => {
    expect(computePickWrite(9, 5, undefined, 'DAMAGED')).toEqual({ pickedQty: 5, reason: null });
  });

  it('keeps the existing reason when a short rewrite names no new one', () => {
    expect(computePickWrite(2, 5, undefined, 'EXPIRED')).toEqual({ pickedQty: 2, reason: 'EXPIRED' });
  });

  it('rejects a reason on a full pick', () => {
    expect(() => computePickWrite(5, 5, 'DAMAGED', null)).toThrow('short');
  });

  it('rejects a reason outside the whitelist', () => {
    expect(() => computePickWrite(2, 5, 'UNDERWEIGHT', null)).toThrow('Reason must be');
  });
});
