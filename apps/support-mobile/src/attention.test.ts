import { describe, expect, it } from 'vitest';
import { buildAttention } from './attention';

describe('buildAttention', () => {
  it('ranks open cases above pending returns above active orders above alerts', () => {
    const items = buildAttention({
      openCases: [{ id: 'c1', subject: 'Late delivery', updatedAt: new Date(), intent: 'delivery' }],
      pendingReturns: [{ id: 'r1', orderId: 'o1', reasonCode: 'DAMAGED' }],
      activeOrders: [{ id: 'o1', status: 'IN_TRANSIT' }],
      unreadAlerts: [{ id: 'n1', title: 'Low stock' }],
    });
    expect(items[0]?.kind).toBe('case');
    expect(items.map((i) => i.kind)).toEqual(['case', 'return', 'order', 'alert']);
  });

  it('ages open cases upward (older = higher weight)', () => {
    const old = buildAttention({
      openCases: [
        { id: 'old', subject: 'Old', updatedAt: new Date(Date.now() - 10 * 3_600_000), intent: 'refund' },
        { id: 'new', subject: 'New', updatedAt: new Date(), intent: 'refund' },
      ],
      pendingReturns: [],
      activeOrders: [],
      unreadAlerts: [],
    });
    expect(old[0]?.id).toBe('old');
  });

  it('caps the list', () => {
    const items = buildAttention(
      {
        openCases: Array.from({ length: 20 }, (_, i) => ({
          id: `c${i}`,
          subject: `S${i}`,
          updatedAt: new Date(),
          intent: 'other',
        })),
        pendingReturns: [],
        activeOrders: [],
        unreadAlerts: [],
      },
      5,
    );
    expect(items).toHaveLength(5);
  });

  it('handles empty input', () => {
    expect(
      buildAttention({ openCases: [], pendingReturns: [], activeOrders: [], unreadAlerts: [] }),
    ).toEqual([]);
  });
});
