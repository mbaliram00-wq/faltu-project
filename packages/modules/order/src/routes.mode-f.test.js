/**
 * ETERNAL_SPLIT Mode F — route-level proof.
 *
 * The service guards are unit-tested in `order.test.ts`, but those tests never
 * prove the HTTP layer actually calls them. These drive the real Express router
 * over a loopback socket: a route check deleted from `routes.ts` turns one of
 * these red, which a service-level test cannot catch.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import express, {} from 'express';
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
    };
    return {
        prisma: {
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
            product: { findFirst: vi.fn(), findMany: vi.fn() },
            store: { findUnique: vi.fn().mockResolvedValue({ isOpen: true }) },
            $transaction: vi.fn(async (fn) => fn(tx)),
        },
    };
});
import { prisma } from '@faltu/db';
import { createOrderRoutes } from './routes.js';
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
    pickerId: null,
    items: [{ id: 'item-1', productId: 'product-1', quantity: 1, unitPricePaisa: 100 }],
    store: { name: 'Test Kitchen', lat: null, lng: null },
};
/** Mutable status the mocked repository reports, advanced as it would in PG. */
let currentStatus = 'PAYMENT_CONFIRMED';
/** ETERNAL_SPLIT fork under test — the composition root's predicate. */
let isMenuStoreFlag = true;
function userFor(role) {
    return { sub: `${role}-1`, role, storeId: 'store-1' };
}
describe('Mode F route-level guard', () => {
    let server;
    let base = '';
    /** Role whose identity the request is made as. */
    let actingAs = 'kitchen';
    beforeEach(() => {
        currentStatus = 'PAYMENT_CONFIRMED';
        row.status = 'PAYMENT_CONFIRMED';
        isMenuStoreFlag = true;
        actingAs = 'kitchen';
        vi.clearAllMocks();
        // Same reference every call, so a later read reflects the last accepted step.
        vi.mocked(prisma.order.findUnique).mockResolvedValue(row);
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 });
        const app = express();
        app.use(express.json());
        app.use((req, _res, next) => {
            req.user = userFor(actingAs);
            next();
        });
        app.use('/orders', createOrderRoutes({ isMenuStore: async () => isMenuStoreFlag }));
        server = app.listen(0);
        base = `http://127.0.0.1:${server.address().port}`;
    });
    afterAll(() => {
        server?.close();
    });
    async function patchStatus(to, expected, role) {
        if (role)
            actingAs = role;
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
        await patchStatus('STORE_ACCEPTED', 200, 'partner');
        await patchStatus('PICKING', 200, 'picker');
    }, 15_000);
    it('refuses a picker reading a menu-store picklist, empties it for kitchen', async () => {
        actingAs = 'picker';
        let res = await fetch(`${base}/orders/order-1/picklist`);
        expect(res.status).toBe(403);
        actingAs = 'kitchen';
        res = await fetch(`${base}/orders/order-1/picklist`);
        expect(res.status).toBe(200);
        const body = (await res.json());
        expect(body.items).toEqual([]);
        expect(prisma.picklist.create).not.toHaveBeenCalled();
    }, 15_000);
});
//# sourceMappingURL=routes.mode-f.test.js.map