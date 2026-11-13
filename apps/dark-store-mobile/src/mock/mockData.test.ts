import { describe, expect, it } from 'vitest';
import { buildMockDay, canTransition, scenarioData, statusPath } from './mockData';
import { makeMockClient } from './mockClient';

const DELIVERY_FEE_PAISA = 2900;
const FREE_DELIVERY_ABOVE_PAISA = 19900;

describe('mock dataset', () => {
  it('prices every order as subtotal + city delivery fee', () => {
    for (const o of buildMockDay().orders) {
      const subtotal = o.items.reduce((s, it) => s + it.quantity * it.unitPricePaisa, 0);
      const fee = subtotal >= FREE_DELIVERY_ABOVE_PAISA ? 0 : DELIVERY_FEE_PAISA;
      expect(o.totalPaisa).toBe(subtotal + fee);
    }
  });

  it('walks only canonical transitions', () => {
    for (const to of ['PAYMENT_CONFIRMED', 'PICKING', 'PACKED', 'DELIVERED', 'CANCELLED']) {
      const path = statusPath(to);
      expect(path[0]).toBe('CREATED');
      expect(path.at(-1)).toBe(to);
      for (let i = 1; i < path.length; i++) {
        expect(canTransition(path[i - 1] as string, path[i] as string)).toBe(true);
      }
    }
  });

  it('emits a legal timeline per order', async () => {
    const { client } = makeMockClient('normal');
    const orders = await client.listOrders();
    expect(orders.length).toBeGreaterThan(0);
    for (const o of orders) {
      const timeline = await client.getOrderTimeline(o.id);
      expect(timeline.events.length).toBeGreaterThan(0);
      for (const ev of timeline.events) {
        expect(canTransition(ev.fromStatus, ev.toStatus)).toBe(true);
      }
      expect(timeline.events.at(-1)?.toStatus).toBe(o.status);
    }
  });

  it('rejects a transition the server would refuse', async () => {
    const { client } = makeMockClient('normal');
    const orders = await client.listOrders();
    const delivered = orders.find((o) => String(o.status) === 'DELIVERED');
    expect(delivered).toBeDefined();
    await expect(client.transitionOrderStatus(delivered!.id, 'PICKING')).rejects.toThrow(/illegal transition/);
  });

  it('rebuilds the same dataset for the same seed and clock', () => {
    const now = Date.UTC(2026, 10, 12, 8, 30, 0);
    const first = buildMockDay({ now });
    const second = buildMockDay({ now });
    expect(second).toEqual(first);
  });

  it('keeps scenario data deterministic and anchored to the base dataset clock', () => {
    const base = buildMockDay({ now: Date.UTC(2026, 10, 12, 8, 30, 0) });
    const first = scenarioData(base, 'busy');
    const second = scenarioData(base, 'busy');
    expect(second).toEqual(first);
    expect(new Date(first.orders[first.orders.length - 1]!.createdAt).getTime()).toBeLessThanOrEqual(
      Date.parse(base.store.updatedAt),
    );
  });


  it('does not report dispatch or return operations as successful when they are not simulated', async () => {
    const { client } = makeMockClient('normal');
    await expect(client.assignDispatch('missing-order')).rejects.toThrow(/dispatch assignment requires the backend workflow/);
    await expect(client.createDispatchOffers('missing-order')).rejects.toThrow(/dispatch offers require the backend workflow/);
    await expect(client.completeOrderReturn('missing-order')).rejects.toThrow(/return completion requires the backend workflow/);
  });

  it('rejects operations outside the seeded store and illegal cancellation', async () => {
    const { client } = makeMockClient('normal');
    await expect(client.getStore('another-store')).rejects.toThrow(/only supports the seeded demo store/);
    await expect(client.listStoreInventory('another-store')).rejects.toThrow(/only supports the seeded demo store/);
    const delivered = (await client.listOrders()).find((order) => String(order.status) === 'DELIVERED');
    expect(delivered).toBeDefined();
    await expect(client.cancelOrder(delivered!.id)).rejects.toThrow(/illegal transition/);
  });

  it('validates picker quantities and inventory mutations', async () => {
    const { client } = makeMockClient('normal');
    const orders = await client.listOrders();
    const order = orders.find((candidate) => candidate.status === 'PICKING' && candidate.items.length > 0);
    expect(order).toBeDefined();
    const item = order!.items[0]!;
    await expect(client.setPickItemPickedQty(order!.id, item.productId, item.quantity + 1)).rejects.toThrow(/invalid picked quantity/);
    await expect(client.restockInventory('22222222-2222-4222-8222-222222222222', item.productId, -1)).rejects.toThrow(/positive integer/);
    await expect(client.postInventoryCount('22222222-2222-4222-8222-222222222222', [{ productId: item.productId, countedQty: -1 }])).rejects.toThrow(/non-negative integer/);
  });

  it('matches picker lifecycle and substitution category/price rules', async () => {
    const { client, state } = makeMockClient('normal');
    const original = state.products.find((product) => product.name === 'Amul Butter 100g')!;
    const allowed = state.products.find((product) => product.name === 'Amul Milk 1L')!;
    const tooExpensive = state.products.find((product) => product.name === 'Pouch Paneer 200g')!;
    const order = state.orders[0]!;
    order.status = 'PICKING';
    order.items = [{
      productId: original.id,
      quantity: 1,
      unitPricePaisa: original.pricePaisa,
      name: original.name,
    }];

    const candidates = await client.suggestSubstituteCandidates(order.id, original.id);
    expect(candidates.map((candidate) => candidate.productId)).toContain(allowed.id);
    expect(candidates.map((candidate) => candidate.productId)).not.toContain(tooExpensive.id);
    await expect(client.substituteOrderItem(order.id, {
      productId: original.id,
      substituteProductId: tooExpensive.id,
    })).rejects.toThrow(/substitute too expensive/);

    const otherCategory = state.products.find((product) => product.category !== original.category)!;
    await expect(client.substituteOrderItem(order.id, {
      productId: original.id,
      substituteProductId: otherCategory.id,
    })).rejects.toThrow(/same category/);

    const updated = await client.substituteOrderItem(order.id, {
      productId: original.id,
      substituteProductId: allowed.id,
    });
    expect(updated.items[0]?.productId).toBe(allowed.id);
    expect(updated.items[0]?.substituteOfProductId).toBe(original.id);
    await expect(client.substituteOrderItem(order.id, {
      productId: allowed.id,
      substituteProductId: original.id,
    })).rejects.toThrow(/already substituted/);
  });

  it('rejects picker quantity updates outside PICKING', async () => {
    const { client } = makeMockClient('normal');
    const order = (await client.listOrders())[0]!;
    await expect(client.setPickItemPickedQty(order.id, order.items[0]!.productId, 1)).rejects.toThrow(
      /require PICKING status/,
    );
  });

});
