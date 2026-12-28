import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@faltu/db';
import { transitionOrder } from '@faltu/modules/order';
import { dispatchOrderTransitions } from './dispatch-order.js';

vi.mock('@faltu/db', () => ({ prisma: { order: { findUnique: vi.fn() } } }));
vi.mock('@faltu/modules/order', () => ({ transitionOrder: vi.fn() }));

describe('dispatch to order transaction wiring', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ updatedAt: new Date() } as never);
  });

  it('forwards the claim to Order and records one assignment only after commit', async () => {
    const record = vi.fn();
    const stock = { isMenuStore: vi.fn() };
    const claim = vi.fn().mockResolvedValue(undefined);
    const tx = { dispatchAssignment: {}, dispatchOffer: {} };
    vi.mocked(transitionOrder).mockImplementationOnce(async (id, status, actorId, deps, opts) => {
      expect([id, status, actorId]).toEqual(['o', 'ASSIGNED', 'operator']);
      expect(deps).toBe(stock);
      expect(opts?.claimAssignment).toBe(claim);
      await opts?.claimAssignment?.(tx as never);
      expect(record).not.toHaveBeenCalled();
      return { id, status } as never;
    });
    const bridge = dispatchOrderTransitions(stock, record);
    await expect(bridge.commitAssignment('o', 'operator', claim)).resolves.toEqual({ id: 'o', status: 'ASSIGNED' });
    expect(claim).toHaveBeenCalledExactlyOnceWith(tx);
    expect(record).toHaveBeenCalledExactlyOnceWith(expect.any(Number));
  });

  it('does not emit success after a stale read, rollback or ambiguous commit', async () => {
    const record = vi.fn();
    const bridge = dispatchOrderTransitions({}, record);
    const claim = vi.fn();
    vi.mocked(transitionOrder).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('commit unknown'));
    await expect(bridge.commitAssignment('o', 'rider', claim)).resolves.toBeNull();
    await expect(bridge.commitAssignment('o', 'rider', claim)).rejects.toThrow('commit unknown');
    expect(claim).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('leaves legacy recovery on the canonical transition without creating another assignment', async () => {
    const record = vi.fn();
    const bridge = dispatchOrderTransitions({}, record);
    vi.mocked(transitionOrder).mockResolvedValueOnce({ id: 'o', status: 'ASSIGNED' } as never);
    await expect(bridge.transitionOrder('o', 'ASSIGNED', 'sweep')).resolves.toMatchObject({ status: 'ASSIGNED' });
    expect(vi.mocked(transitionOrder).mock.calls[0]?.[4]?.claimAssignment).toBeUndefined();
    expect(record).toHaveBeenCalledOnce();
  });
});
