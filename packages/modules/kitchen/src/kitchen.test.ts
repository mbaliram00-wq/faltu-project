import { describe, it, expect, beforeEach } from 'vitest';
import { KitchenService, memKitchenKv, isOpen } from './index.js';

describe('isOpen', () => {
  it('honors hours window', () => {
    expect(isOpen({ open: '09:00', close: '23:00' }, 10 * 60)).toBe(true);
    expect(isOpen({ open: '09:00', close: '23:00' }, 8 * 60)).toBe(false);
    expect(isOpen({ open: '09:00', close: '23:00' }, 23 * 60)).toBe(false); // close exclusive
  });
});

describe('KitchenService', () => {
  let kv: ReturnType<typeof memKitchenKv>;
  let svc: KitchenService;
  let kitchenId: string;
  const at = '2026-08-02T14:00:00Z'; // 14:00 UTC — inside 09:00–23:00

  beforeEach(async () => {
    kv = memKitchenKv();
    svc = new KitchenService(kv);
    const k = await svc.registerKitchen({
      name: 'Biryani House',
      cuisine: 'north-indian',
      commissionPct: 18,
      prepSlaMin: 25,
      hours: { open: '09:00', close: '23:00' },
      status: 'active',
    });
    kitchenId = k.id;
  });

  it('menu add + availability toggle', async () => {
    const m = await svc.addMenuItem({
      kitchenId,
      name: 'Chicken Biryani',
      pricePaisa: 24_000,
      veg: false,
      available: true,
      prepMinutes: 18,
    });
    expect(await svc.listMenu(kitchenId)).toHaveLength(1);
    await svc.setAvailability(m.id, false);
    expect((await svc.getMenuItem(m.id))?.available).toBe(false);
  });

  it('routes order with commission, guards statuses, fires onReady', async () => {
    const m1 = await svc.addMenuItem({ kitchenId, name: 'Biryani', pricePaisa: 24_000, veg: false, available: true, prepMinutes: 18 });
    const m2 = await svc.addMenuItem({ kitchenId, name: 'Raita', pricePaisa: 4_000, veg: true, available: true, prepMinutes: 5 });
    const order = await svc.routeOrder({
      kitchenId,
      buyerOrderId: 'bo1',
      items: [{ menuItemId: m1.id, quantity: 2 }, { menuItemId: m2.id, quantity: 1 }],
      at,
    });
    expect(order.totalPaisa).toBe(2 * 24_000 + 4_000); // 52_000
    expect(order.commissionPaisa).toBe(9_360); // 18%
    expect(order.netPaisa).toBe(42_640);

    await expect(svc.transitionOrder(order.id, 'READY')).rejects.toThrow('only PREPARING');
    await svc.transitionOrder(order.id, 'CONFIRMED', { at });
    expect((await svc.getOrder(order.id))?.dueAt).toBeTruthy();
    await svc.transitionOrder(order.id, 'PREPARING');
    let readyFired = false;
    await svc.transitionOrder(order.id, 'READY', { onReady: async () => { readyFired = true; } });
    expect(readyFired).toBe(true);
    expect((await svc.getOrder(order.id))?.readyAt).toBeTruthy();
    await svc.transitionOrder(order.id, 'PICKED_UP');
    expect((await svc.getOrder(order.id))?.status).toBe('PICKED_UP');
  });

  it('rejects when kitchen closed or paused', async () => {
    const m = await svc.addMenuItem({ kitchenId, name: 'X', pricePaisa: 1_000, veg: true, available: true, prepMinutes: 5 });
    await expect(
      svc.routeOrder({ kitchenId, buyerOrderId: 'bo2', items: [{ menuItemId: m.id, quantity: 1 }], at: '2026-08-02T08:00:00Z' }),
    ).rejects.toThrow('kitchen closed');
    // pause via direct mutation of stored record
    const k = await svc.getKitchen(kitchenId);
    k!.status = 'paused';
    await kv.set(`werone:kitchen:${kitchenId}`, JSON.stringify(k));
    await expect(
      svc.routeOrder({ kitchenId, buyerOrderId: 'bo3', items: [{ menuItemId: m.id, quantity: 1 }], at }),
    ).rejects.toThrow('kitchen paused');
  });

  it('rejects unavailable item', async () => {
    const m = await svc.addMenuItem({ kitchenId, name: 'Sold Out', pricePaisa: 1_000, veg: true, available: false, prepMinutes: 5 });
    await expect(
      svc.routeOrder({ kitchenId, buyerOrderId: 'bo4', items: [{ menuItemId: m.id, quantity: 1 }], at }),
    ).rejects.toThrow('unavailable');
  });

  it('SLA lateness detection', async () => {
    const m = await svc.addMenuItem({ kitchenId, name: 'Slow', pricePaisa: 1_000, veg: true, available: true, prepMinutes: 10 });
    const order = await svc.routeOrder({ kitchenId, buyerOrderId: 'bo5', items: [{ menuItemId: m.id, quantity: 1 }], at });
    await svc.transitionOrder(order.id, 'CONFIRMED', { at });
    const late = await svc.getOrder(order.id);
    const dueMs = Date.parse(late!.dueAt!);
    expect(svc.isLate(late!, new Date(dueMs + 60_000).toISOString())).toBe(true);
    expect(svc.isLate(late!, new Date(dueMs - 60_000).toISOString())).toBe(false);
    await svc.transitionOrder(order.id, 'PREPARING');
    await svc.transitionOrder(order.id, 'READY', { at: new Date(dueMs + 60_000).toISOString() });
    const picked = await svc.getOrder(order.id);
    expect(svc.isLate(picked!, new Date(dueMs + 120_000).toISOString())).toBe(false);
  });
});
