/**
 * ETERNAL_SPLIT Mode F — route-level proof.
 *
 * The service guards are unit-tested in `order.test.ts`, but those tests never
 * prove the HTTP layer actually calls them. These drive the real Express router
 * over a loopback socket: a route check deleted from `routes.ts` turns one of
 * these red, which a service-level test cannot catch.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import express, { type Express } from 'express';
import type { Server } from 'node:http';

vi.mock('@faltu/db', () => {
  const orderRow = {
    id: 'order-1',
    buyerId: 'buyer-1',
    storeId: 'store-1',
    status: 'PAYMENT_CONFIRMED',
    totalPaisa: 100,
    createdAt: new Date(),
    updatedAt: new Date(),
    version: 1,
    items: [
      { id: 'item-1', productId: 'product-1', quantity: 1, unitPricePaisa: 100 },
    ],
    store: { name: 'Test Kitchen', lat: null, lng: null },
  };
  const tx = {
    order: {
      findUnique: vi.fn().mockResolvedValue(orderRow),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn(),
    },
    orderEvent: { create: vi.fn().mockResolvedValue({}) },
    orderItem: {},
    deliveryProof: { findUnique: vi.fn().mockResolvedValue(null) },
    pickupHandover: { updateMany: vi.fn().mockResolvedValue({ count: 0 }), findUnique: vi.fn().mockResolvedValue(null) },
    orderMutationIdempotency: { findUnique: vi.fn().mockResolvedValue(null), findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({ id: 'm-1' }), update: vi.fn().mockResolvedValue({}), updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    orderMutationLease: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({}), updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  const prisma = {
    order: {
        findUnique: vi.fn().mockResolvedValue(orderRow),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn(),
      },
      orderEvent: { create: vi.fn().mockResolvedValue({}) },
      orderItem: { create: vi.fn(), update: vi.fn() },
      picklist: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      picklistItem: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      product: { findFirst: vi.fn(), findMany: vi.fn() },
      store: { findUnique: vi.fn().mockResolvedValue({ isOpen: true, partnerId: 'partner-1' }) },
      staff: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
      orderMutationIdempotency: { findUnique: vi.fn().mockResolvedValue(null), findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({ id: 'm-1' }), update: vi.fn().mockResolvedValue({}), updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      orderMutationLease: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({}), updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      $queryRaw: vi.fn().mockResolvedValue([]),
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  tx.order.findUnique = prisma.order.findUnique;
  return { prisma };
});

import { prisma } from '@faltu/db';
import { createOrderRoutes } from './routes.js';
import { AppError } from '@faltu/utils/error';

/**
 * The one row every read resolves to. Mutated in place rather than reassigned,
 * because the mock captures the reference — `status` advances as the order does.
 */
const row = {
  id: 'order-1',
  buyerId: 'buyer-1',
  storeId: 'store-1',
  status: 'PAYMENT_CONFIRMED',
  totalPaisa: 100,
  createdAt: new Date(),
  updatedAt: new Date(),
  version: 1,
  pickerId: null as string | null,
  items: [{ id: 'item-1', productId: 'product-1', quantity: 1, unitPricePaisa: 100 }],
  store: { name: 'Test Kitchen', lat: null, lng: null },
};

/** Mutable status the mocked repository reports, advanced as it would in PG. */
let currentStatus = 'PAYMENT_CONFIRMED';
/** ETERNAL_SPLIT fork under test — the composition root's predicate. */
let isMenuStoreFlag = true;

function userFor(role: string) {
  return { sub: `${role}-1`, role, storeId: 'store-1' } as never;
}

describe('Mode F route-level guard', () => {
  let server: Server;
  let base = '';
  /** Role whose identity the request is made as. */
  let actingAs = 'kitchen';

  beforeEach(() => {
    currentStatus = 'PAYMENT_CONFIRMED';
    row.status = 'PAYMENT_CONFIRMED';
    row.pickerId = null;
    isMenuStoreFlag = true;
    actingAs = 'kitchen';
    vi.clearAllMocks();

    // Same reference every call, so a later read reflects the last accepted step.
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    vi.mocked(prisma.order.findMany).mockResolvedValue([] as never);
    // Secure store-scoped routes require an active Staff mapping; give every
    // test actor the mapping that the test's JWT claims to represent.
    vi.mocked(prisma.staff.findMany).mockResolvedValue([
      { storeId: 'store-1', active: true },
    ] as never);
    vi.mocked(prisma.picklist.findUnique).mockResolvedValue(null as never);
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    app.use(
      '/orders',
      createOrderRoutes({
        isMenuStore: async () => isMenuStoreFlag,
        // Support cancellation preflight — the mode-f suite tests the Mode F
        // guard, not the Support refund policy, so allow every request.
        assertSupportCancellationRefundAllowed: async () => {},
      }) as never,
    );
    app.use((err: unknown, _req: any, res: any, _next: any) => {
      if (err instanceof AppError) { res.status(err.statusCode).json(err.toJson()); return; }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
    });
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterAll(() => {
    server?.close();
  });

  async function patchStatus(to: string, expected: number, role?: string) {
    if (role) actingAs = role;
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: to }),
    });
    expect(res.status).toBe(expected);
    if (res.status === 200) {
      currentStatus = to;
      row.status = to;
    }
    return res;
  }

  async function post(path: string, body: unknown, expected: number, role?: string) {
    if (role) actingAs = role;
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(expected);
    return res;
  }

  it('lets a kitchen refuse a live order it cannot cook', async () => {
    const res = await post('/orders/order-1/merchant-reject', { code: 'KITCHEN_CLOSED' }, 200);
    const body = (await res.json()) as { id: string; mac: string | null };
    expect(body.id).toBe('order-1');
    expect(body.mac).toBeNull();
  }, 15_000);

  it('refuses a picker the merchant reject', async () => {
    await post('/orders/order-1/merchant-reject', { code: 'TOO_BUSY' }, 403, 'picker');
    expect(currentStatus).toBe('PAYMENT_CONFIRMED');
  }, 15_000);

  it('refuses an IOOS reject that names a line the order does not have', async () => {
    await post(
      '/orders/order-1/merchant-reject',
      { code: 'IOOS', productIds: ['not-on-this-order'] },
      400,
    );
    expect(currentStatus).toBe('PAYMENT_CONFIRMED');
  }, 15_000);

  it('parks a buyer cancel on an accepted menu order instead of cancelling it', async () => {
    await patchStatus('STORE_ACCEPTED', 200, 'partner');
    const res = await post('/orders/order-1/cancel', { reason: 'changed my mind' }, 200, 'buyer');
    const body = (await res.json()) as { status: string; mac: string };
    expect(body.mac).toBe('PENDING');
    expect(body.status).toBe('STORE_ACCEPTED');
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  }, 15_000);

  it('lets the kitchen confirm a parked cancel', async () => {
    await patchStatus('STORE_ACCEPTED', 200, 'partner');
    await post('/orders/order-1/cancel', { reason: 'changed my mind' }, 200, 'buyer');
    const res = await post('/orders/order-1/mac', { decision: 'confirm' }, 200, 'kitchen');
    // Answered, so the parked flag is gone from the response shape.
    expect((await res.json()).mac).toBeNull();
  }, 15_000);

  it('lets the kitchen refuse a parked cancel, leaving the order live', async () => {
    await patchStatus('STORE_ACCEPTED', 200, 'partner');
    await post('/orders/order-1/cancel', { reason: 'changed my mind' }, 200, 'buyer');
    const res = await post('/orders/order-1/mac', { decision: 'deny' }, 200, 'kitchen');
    const body = (await res.json()) as { status: string; mac: string | null };
    expect(body.status).toBe('STORE_ACCEPTED');
    expect(body.mac).toBeNull();
  }, 15_000);

  it('refuses a buyer the ability to confirm their own parked cancel', async () => {
    await patchStatus('STORE_ACCEPTED', 200, 'partner');
    await post('/orders/order-1/cancel', { reason: 'changed my mind' }, 200, 'buyer');
    await post('/orders/order-1/mac', { decision: 'confirm' }, 403, 'buyer');
  }, 15_000);

  it('shows a parked cancel on the store order list (the board read)', async () => {
    await patchStatus('STORE_ACCEPTED', 200, 'partner');
    await post('/orders/order-1/cancel', { reason: 'changed my mind' }, 200, 'buyer');
    actingAs = 'kitchen';
    vi.mocked(prisma.order.findMany).mockResolvedValue([row] as never);

    let res = await fetch(`${base}/orders`);
    expect(res.status).toBe(200);
    let list = (await res.json()) as { id: string; mac: string | null }[];
    expect(list).toHaveLength(1);
    expect(list[0]!.mac).toBe('PENDING');

    // Answering the request clears the flag off the same read.
    await post('/orders/order-1/mac', { decision: 'deny' }, 200, 'kitchen');
    res = await fetch(`${base}/orders`);
    list = (await res.json()) as { id: string; mac: string | null }[];
    expect(list[0]!.mac).toBeNull();
  }, 15_000);

  it('walks a kitchen order accept → prep → ready on a menu store', async () => {
    const res = await patchStatus('STORE_ACCEPTED', 200);
    expect((await res.json()).status).toBe('STORE_ACCEPTED');

    await patchStatus('PICKING', 200);
    await patchStatus('PACKED', 200);
    expect(currentStatus).toBe('PACKED');
  }, 15_000);

  it('refuses a picker the prep step of a menu-store order', async () => {
    // A picker cannot accept (PICKER_TO has no STORE_ACCEPTED), so the partner
    // accepts first — then the floor role is the only thing that differs.
    await patchStatus('STORE_ACCEPTED', 200, 'partner');
    await patchStatus('PICKING', 403, 'picker');
    expect(currentStatus).toBe('STORE_ACCEPTED');
  }, 15_000);

  it('refuses a packer the seal step of a menu-store order', async () => {
    await patchStatus('STORE_ACCEPTED', 200, 'partner');
    await patchStatus('PICKING', 200, 'kitchen');
    await patchStatus('PACKED', 403, 'packer');
    expect(currentStatus).toBe('PICKING');
  }, 15_000);

  it('keeps the pick floor open for a picker on a stocked store', async () => {
    // Control: identical actor, identical transition — only the fork differs.
    isMenuStoreFlag = false;
    await patchStatus('STORE_ACCEPTED', 200, 'manager');
    await patchStatus('PICKING', 200, 'picker');
  }, 15_000);

  it('allows only the assigned picker to write a dark-store picklist', async () => {
    isMenuStoreFlag = false;
    currentStatus = 'PICKING';
    row.status = 'PICKING';
    row.pickerId = 'picker-1';
    vi.mocked(prisma.picklist.findUnique).mockResolvedValue({
      id: 'picklist-1',
      orderId: 'order-1',
      storeId: 'store-1',
      status: 'PICKING',
      items: [{ id: 'line-1', productId: 'product-1', quantity: 1, pickedQty: 0, picked: false, reason: null }],
    } as never);

    actingAs = 'packer';
    let res = await fetch(`${base}/orders/order-1/picklist/item`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ productId: 'product-1', pickedQty: 1 }),
    });
    expect(res.status).toBe(403);
    expect(prisma.picklist.findUnique).not.toHaveBeenCalled();
    expect(prisma.picklistItem.updateMany).not.toHaveBeenCalled();

    actingAs = 'picker';
    res = await fetch(`${base}/orders/order-1/picklist/item`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ productId: 'product-1', pickedQty: 1 }),
    });
    expect(res.status).toBe(200);
    expect(prisma.picklistItem.updateMany).toHaveBeenCalledTimes(1);
  }, 15_000);

  it('refuses a picker reading a menu-store picklist, empties it for kitchen', async () => {
    actingAs = 'picker';
    let res = await fetch(`${base}/orders/order-1/picklist`);
    expect(res.status).toBe(403);

    actingAs = 'kitchen';
    res = await fetch(`${base}/orders/order-1/picklist`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: unknown[] };
    expect(body.items).toEqual([]);
    expect(prisma.picklist.create).not.toHaveBeenCalled();
  }, 15_000);

  // ── Mode Q (Blinkit shape): the buyer cancel window closes at the bag ────
  // Two harness facts shape these: the loopback app has no JSON error middleware
  // (an AppError surfaces as the Express default HTML page, so the status code
  // is the only thing to assert on a rejection), and the mocked repository never
  // advances `row.status`, so a 200 is the proof a cancel was accepted — the
  // response body still reports the pre-cancel status.
  describe('dark-store cancel window', () => {
    /** Park the mocked repository at a status the sealed bag would have. */
    function atStatus(status: string) {
      currentStatus = status;
      row.status = status;
    }

    it('409s a buyer cancel once a dark-store order is packed', async () => {
      isMenuStoreFlag = false;
      atStatus('PACKED');
      await post('/orders/order-1/cancel', { reason: 'changed my mind' }, 409, 'buyer');
    }, 15_000);

    it('still lets a buyer cancel while the bag is open (PICKING)', async () => {
      isMenuStoreFlag = false;
      atStatus('PICKING');
      await post('/orders/order-1/cancel', { reason: 'changed my mind' }, 200, 'buyer');
    }, 15_000);

    it('still lets support cancel a packed dark-store order', async () => {
      isMenuStoreFlag = false;
      atStatus('PACKED');
      await post('/orders/order-1/cancel', { reason: 'buyer refused at door' }, 200, 'support');
    }, 15_000);

    it('keeps the restaurant MAC path — a packed menu order still parks', async () => {
      atStatus('PACKED');
      const res = await post('/orders/order-1/cancel', { reason: 'changed my mind' }, 200, 'buyer');
      const body = (await res.json()) as { status: string; mac: string };
      expect(body.mac).toBe('PENDING');
      expect(body.status).toBe('PACKED');
    }, 15_000);
  });
});
