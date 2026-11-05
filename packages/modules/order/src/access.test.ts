import { describe, it, expect } from 'vitest';
import {
  canAccessOrder,
  canRequestTransition,
  canUpdatePicklist,
  ownsPickTask,
  listsStoreOrders,
  riderOwnsAssignment,
  pickFloorBlocked,
  kitchenFloorBlocked,
  reattemptBlocked,
} from './access.js';

describe('pickFloorBlocked', () => {
  it('blocks picker and packer on a menu store', () => {
    expect(pickFloorBlocked('picker', true)).toBe(true);
    expect(pickFloorBlocked('packer', true)).toBe(true);
  });

  it('keeps kitchen and partner on a menu store', () => {
    for (const role of ['kitchen', 'partner', 'manager', 'admin', 'support', 'rider', 'buyer']) {
      expect(pickFloorBlocked(role, true)).toBe(false);
    }
  });

  it('never blocks a stocked store', () => {
    expect(pickFloorBlocked('picker', false)).toBe(false);
    expect(pickFloorBlocked('packer', false)).toBe(false);
  });
});

describe('kitchenFloorBlocked', () => {
  it('blocks partner and kitchen accept/prep verbs on a dark store', () => {
    for (const status of ['STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']) {
      expect(kitchenFloorBlocked('partner', false, status)).toBe(true);
      expect(kitchenFloorBlocked('kitchen', false, status)).toBe(true);
    }
  });

  it('allows partner cancel on a dark store', () => {
    expect(kitchenFloorBlocked('partner', false, 'CANCELLED')).toBe(false);
  });

  it('never blocks on a menu store', () => {
    expect(kitchenFloorBlocked('partner', true, 'STORE_ACCEPTED')).toBe(false);
    expect(kitchenFloorBlocked('kitchen', true, 'PICKING')).toBe(false);
  });

  it('never blocks picker, packer, rider, or manager', () => {
    for (const role of ['picker', 'packer', 'rider', 'manager', 'admin']) {
      expect(kitchenFloorBlocked(role, false, 'STORE_ACCEPTED')).toBe(false);
    }
  });
});

describe('reattemptBlocked', () => {
  it('allows retry after first and second failure', () => {
    expect(reattemptBlocked(0)).toBe(false);
    expect(reattemptBlocked(1)).toBe(false);
    expect(reattemptBlocked(2)).toBe(false);
  });

  it('blocks third failure from retrying', () => {
    expect(reattemptBlocked(3)).toBe(true);
  });
});

describe('canAccessOrder', () => {
  const order = { buyerId: 'buyer-1', storeId: 'store-1' };

  it('allows the owner, admin, and support', () => {
    expect(canAccessOrder({ sub: 'buyer-1', role: 'buyer' }, order)).toBe(true);
    expect(canAccessOrder({ sub: 'admin-1', role: 'admin' }, order)).toBe(true);
    expect(canAccessOrder({ sub: 's1', role: 'support' }, order)).toBe(true);
  });

  it('allows store staff for matching store', () => {
    for (const role of ['partner', 'picker', 'packer', 'rider', 'kitchen', 'manager'] as const) {
      expect(canAccessOrder({ sub: 's1', role, storeId: 'store-1' }, order)).toBe(true);
    }
  });

  it('denies wrong store / other buyer', () => {
    expect(canAccessOrder({ sub: 'buyer-2', role: 'buyer' }, order)).toBe(false);
    expect(canAccessOrder({ sub: 'p1', role: 'picker', storeId: 'store-2' }, order)).toBe(false);
  });

  it('enforce gate: same-store allowed, cross-store denied, policy-deny wins', () => {
    const allow = () => true;
    expect(canAccessOrder({ sub: 's1', role: 'picker', storeId: 'store-1' }, order, allow)).toBe(true);
    expect(canAccessOrder({ sub: 'p1', role: 'picker', storeId: 'store-2' }, order, allow)).toBe(false);
    expect(canAccessOrder({ sub: 's1', role: 'picker', storeId: 'store-1' }, order, () => false)).toBe(false);
  });
});

describe('listsStoreOrders', () => {
  it('covers store staff roles', () => {
    expect(listsStoreOrders('kitchen')).toBe(true);
    expect(listsStoreOrders('manager')).toBe(true);
    expect(listsStoreOrders('buyer')).toBe(false);
  });
});

describe('riderOwnsAssignment', () => {
  it('allows the assigned rider only', () => {
    expect(riderOwnsAssignment({ sub: 'r1', role: 'rider' }, 'r1')).toBe(true);
    expect(riderOwnsAssignment({ sub: 'r1', role: 'rider' }, 'r2')).toBe(false);
    expect(riderOwnsAssignment({ sub: 'r1', role: 'rider' }, null)).toBe(false);
  });

  it('passes non-riders through (their role matrix gates them)', () => {
    for (const role of ['admin', 'support', 'partner', 'manager', 'kitchen'] as const) {
      expect(riderOwnsAssignment({ sub: 'x', role }, null)).toBe(true);
      expect(riderOwnsAssignment({ sub: 'x', role }, 'someone-else')).toBe(true);
    }
  });
});

describe('canRequestTransition', () => {
  const order = { storeId: 'store-1', pickerId: 'picker-1' };

  it('packer may pack a picker-claimed order and may not start a pick', () => {
    expect(
      canRequestTransition(
        { sub: 'pk', role: 'packer', storeId: 'store-1' },
        'PICKING',
        'PACKED',
        order,
      ),
    ).toBe(true);
    expect(
      canRequestTransition(
        { sub: 'pk', role: 'packer', storeId: 'store-1' },
        'STORE_ACCEPTED',
        'PICKING',
        order,
      ),
    ).toBe(false);
  });

  it('packer cannot pack a floor order before a picker has claimed it', () => {
    const unclaimed = { storeId: 'store-1', pickerId: null };
    expect(
      canRequestTransition(
        { sub: 'pk', role: 'packer', storeId: 'store-1' },
        'PICKING',
        'PACKED',
        unclaimed,
      ),
    ).toBe(false);
  });

  it('kitchen may accept and pack', () => {
    expect(
      canRequestTransition(
        { sub: 'k', role: 'kitchen', storeId: 'store-1' },
        'PAYMENT_CONFIRMED',
        'STORE_ACCEPTED',
        order,
      ),
    ).toBe(true);
    expect(
      canRequestTransition(
        { sub: 'k', role: 'kitchen', storeId: 'store-1' },
        'PICKING',
        'PACKED',
        order,
      ),
    ).toBe(true);
  });

  it('partner and kitchen may decline (cancel) a paid order; machine still gates', () => {
    for (const role of ['partner', 'kitchen']) {
      expect(
        canRequestTransition(
          { sub: role[0]!, role, storeId: 'store-1' },
          'PAYMENT_CONFIRMED',
          'CANCELLED',
          order,
        ),
      ).toBe(true);
      expect(
        canRequestTransition(
          { sub: role[0]!, role, storeId: 'store-1' },
          'PACKED',
          'CANCELLED',
          order,
        ),
      ).toBe(true);
      // post-assignment cancel stays machine-illegal for everyone but admin/support paths
      expect(
        canRequestTransition(
          { sub: role[0]!, role, storeId: 'store-1' },
          'IN_TRANSIT',
          'CANCELLED',
          order,
        ),
      ).toBe(false);
      // wrong store never passes
      expect(
        canRequestTransition(
          { sub: role[0]!, role, storeId: 'store-other' },
          'PAYMENT_CONFIRMED',
          'CANCELLED',
          order,
        ),
      ).toBe(false);
    }
  });

  it('manager may cancel but cannot bypass rider fulfillment or delivery proof', () => {
    expect(
      canRequestTransition(
        { sub: 'm', role: 'manager', storeId: 'store-1' },
        'CREATED',
        'CANCELLED',
        order,
      ),
    ).toBe(true);

    for (const [from, to] of [
      ['ASSIGNED', 'PICKED_UP'],
      ['PICKED_UP', 'IN_TRANSIT'],
      ['IN_TRANSIT', 'DELIVERED'],
    ] as const) {
      expect(
        canRequestTransition(
          { sub: 'm', role: 'manager', storeId: 'store-1' },
          from,
          to,
          order,
        ),
      ).toBe(false);
    }
  });

  it('rider and manager may mark RETURNED after failed delivery', () => {
    expect(
      canRequestTransition(
        { sub: 'r', role: 'rider', storeId: 'store-1' },
        'FAILED_DELIVERY',
        'RETURNED',
        order,
      ),
    ).toBe(true);
    expect(
      canRequestTransition(
        { sub: 'm', role: 'manager', storeId: 'store-1' },
        'FAILED_DELIVERY',
        'RETURNED',
        order,
      ),
    ).toBe(true);
  });

  it('buyer may request return after DELIVERED', () => {
    expect(
      canRequestTransition(
        { sub: 'b', role: 'buyer' },
        'DELIVERED',
        'RETURN_REQUESTED',
        order,
      ),
    ).toBe(true);
    expect(
      canRequestTransition(
        { sub: 'b', role: 'buyer' },
        'RETURN_REQUESTED',
        'RETURNED',
        order,
      ),
    ).toBe(false);
  });

  it('ops roles (admin/support) may reject a return request; buyer/partner/rider/manager may not', () => {
    for (const role of ['support', 'admin']) {
      expect(
        canRequestTransition(
          { sub: role[0]!, role, storeId: 'store-1' },
          'RETURN_REQUESTED',
          'REJECTED',
          order,
        ),
      ).toBe(true);
    }
    for (const role of ['partner', 'rider', 'manager']) {
      expect(
        canRequestTransition(
          { sub: role[0]!, role, storeId: 'store-1' },
          'RETURN_REQUESTED',
          'REJECTED',
          order,
        ),
      ).toBe(false);
    }
    expect(
      canRequestTransition(
        { sub: 'b', role: 'buyer' },
        'RETURN_REQUESTED',
        'REJECTED',
        order,
      ),
    ).toBe(false);
  });

  it('partner/support may complete post-delivery return', () => {
    expect(
      canRequestTransition(
        { sub: 'p', role: 'partner', storeId: 'store-1' },
        'RETURN_REQUESTED',
        'RETURNED',
        order,
      ),
    ).toBe(true);
    expect(
      canRequestTransition(
        { sub: 's', role: 'support' },
        'RETURN_REQUESTED',
        'RETURNED',
        order,
      ),
    ).toBe(true);
  });

  it('kitchen cannot deliver', () => {
    expect(
      canRequestTransition(
        { sub: 'k', role: 'kitchen', storeId: 'store-1' },
        'IN_TRANSIT',
        'DELIVERED',
        order,
      ),
    ).toBe(false);
  });

  it('support may cancel but cannot synthesize REFUNDED through a generic status transition', () => {
    expect(canRequestTransition({ sub: 's', role: 'support' }, 'CREATED', 'CANCELLED')).toBe(true);
    expect(canRequestTransition({ sub: 's', role: 'support' }, 'CANCELLED', 'REFUNDED')).toBe(false);
    expect(
      canRequestTransition({ sub: 's', role: 'support' }, 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED'),
    ).toBe(false);
  });
  it('admin cannot synthesize pickup, transit, or delivery via generic status', () => {
    const order = { storeId: 'store-1' };
    for (const to of ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
      expect(
        canRequestTransition({ sub: 'a', role: 'admin' }, 'ASSIGNED', to, order),
      ).toBe(false);
    }
    // other admin transitions stay available
    expect(canRequestTransition({ sub: 'a', role: 'admin' }, 'PAYMENT_CONFIRMED', 'CANCELLED', order)).toBe(true);
  });

  it('rider may progress through fulfillment but delivery requires the proof endpoint', () => {
    const order = { storeId: 'store-1' };
    const r = { sub: 'r', role: 'rider', storeId: 'store-1' };
    expect(canRequestTransition(r, 'ASSIGNED', 'PICKED_UP', order)).toBe(true);
    expect(canRequestTransition(r, 'PICKED_UP', 'IN_TRANSIT', order)).toBe(true);
    expect(canRequestTransition(r, 'IN_TRANSIT', 'DELIVERED', order)).toBe(false);
  });


  it('packer cannot claim a pick but can complete the approved pack transition', () => {
    const packer = { sub: 'packer-1', role: 'packer' as const, storeId: 'store-1' };
    expect(canRequestTransition(packer, 'STORE_ACCEPTED', 'PICKING', order)).toBe(false);
    expect(canRequestTransition(packer, 'PICKING', 'PACKED', order)).toBe(true);
    expect(canRequestTransition(packer, 'PACKING', 'PACKED', order)).toBe(true);
    expect(canRequestTransition(packer, 'PACKED', 'CANCELLED', order)).toBe(false);
  });

  it('partner and manager keep grocery store acceptance but cannot execute dark-store floor transitions', () => {
    for (const role of ['partner', 'manager'] as const) {
      const user = { sub: role, role, storeId: 'store-1' };
      expect(canRequestTransition(user, 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', order)).toBe(true);
      expect(canRequestTransition(user, 'PACKED', 'CANCELLED', order)).toBe(true);
      for (const [from, to] of [
        ['STORE_ACCEPTED', 'PICKING'],
        ['PICKING', 'PACKING'],
        ['PICKING', 'PACKED'],
        ['PACKING', 'PACKED'],
      ] as const) {
        expect(canRequestTransition(user, from, to, order)).toBe(false);
      }
    }
  });

  it('preserves restaurant partner preparation while keeping the grocery floor picker-owned', () => {
    const partner = { sub: 'partner-1', role: 'partner' as const, storeId: 'menu-store' };
    expect(canRequestTransition(partner, 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', { storeId: 'menu-store' }, true)).toBe(true);
    expect(canRequestTransition(partner, 'STORE_ACCEPTED', 'PICKING', { storeId: 'menu-store' }, true)).toBe(true);
    expect(canRequestTransition(partner, 'PICKING', 'PACKING', { storeId: 'menu-store' }, true)).toBe(true);
    expect(canRequestTransition(partner, 'PACKING', 'PACKED', { storeId: 'menu-store' }, true)).toBe(true);
    expect(canRequestTransition(partner, 'STORE_ACCEPTED', 'PICKING', { storeId: 'menu-store' }, false)).toBe(false);
  });
}); 

describe('canUpdatePicklist', () => {
  it('allows only the picker who claimed an in-progress order', () => {
    expect(
      canUpdatePicklist(
        { sub: 'picker-1', role: 'picker', storeId: 'store-1' },
        { status: 'PICKING', pickerId: 'picker-1' },
      ),
    ).toBe(true);
  });

  it('denies partner, manager, packer, admin and kitchen even when the order is assigned', () => {
    for (const role of ['partner', 'manager', 'packer', 'admin', 'kitchen'] as const) {
      expect(
        canUpdatePicklist(
          { sub: role, role, storeId: 'store-1' },
          { status: 'PICKING', pickerId: role },
        ),
      ).toBe(false);
    }
  });

  it('denies a different picker and any order outside PICKING', () => {
    const picker = { sub: 'picker-1', role: 'picker' as const, storeId: 'store-1' };
    expect(canUpdatePicklist(picker, { status: 'PICKING', pickerId: 'picker-2' })).toBe(false);
    expect(canUpdatePicklist(picker, { status: 'PACKED', pickerId: 'picker-1' })).toBe(false);
    expect(canUpdatePicklist(picker, { status: 'STORE_ACCEPTED', pickerId: null })).toBe(false);
  });
});

describe('ownsPickTask', () => {
  it('allows the picker recorded on the order only', () => {
    expect(ownsPickTask(
      { sub: 'picker-1', role: 'picker', storeId: 'store-1' },
      { pickerId: 'picker-1' },
    )).toBe(true);
    expect(ownsPickTask(
      { sub: 'picker-1', role: 'picker', storeId: 'store-1' },
      { pickerId: 'picker-2' },
    )).toBe(false);
  });

  it('does not grant task ownership to partner, manager or packer', () => {
    for (const role of ['partner', 'manager', 'packer'] as const) {
      expect(ownsPickTask(
        { sub: role, role, storeId: 'store-1' },
        { pickerId: role },
      )).toBe(false);
    }
  });
});
