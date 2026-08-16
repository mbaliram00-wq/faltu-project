import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { ordersListFork } from './versioned-handlers.js';

const m = vi.hoisted(() => ({
  listOrders: vi.fn(),
  listOrdersByStore: vi.fn(),
  listFilter: vi.fn((r: Request) => ({})),
  listsAllOrders: vi.fn(() => true),
  listsStoreOrders: vi.fn(() => false),
}));

vi.mock('@faltu/modules/order', () => ({
  listOrders: m.listOrders,
  listOrdersByStore: m.listOrdersByStore,
  listFilter: m.listFilter,
  listsAllOrders: m.listsAllOrders,
  listsStoreOrders: m.listsStoreOrders,
}));

const res = () =>
  ({ json: vi.fn(), status: vi.fn().mockReturnThis() }) as unknown as Response;

const req = (over: Record<string, unknown> = {}) =>
  ({ query: {}, headers: {}, ...over }) as unknown as Request;

beforeEach(() => {
  vi.clearAllMocks();
  m.listsAllOrders.mockReturnValue(true);
  m.listsStoreOrders.mockReturnValue(false);
  m.listOrders.mockResolvedValue([{ id: 'o1' }]);
});

describe('ordersListFork', () => {
  it('falls through via next() for non-2026-08-01 versions', async () => {
    const next = vi.fn() as unknown as NextFunction;
    ordersListFork(req({ apiVersion: '2026-07-01' }), res(), next);
    expect(next).toHaveBeenCalled();
  });

  it('falls through when no version is negotiated', async () => {
    const next = vi.fn() as unknown as NextFunction;
    ordersListFork(req(), res(), next);
    expect(next).toHaveBeenCalled();
  });

  it('returns empty store list for store role without storeId', async () => {
    m.listsStoreOrders.mockReturnValue(true);
    const r = res();
    await new Promise<void>((done) => {
      ordersListFork(req({ apiVersion: '2026-08-01', user: { sub: 's1', role: 'store' } }), r, () => done());
      setImmediate(done);
    });
    expect(r.json).toHaveBeenCalledWith({ orders: [], meta: { count: 0, version: '2026-08-01' } });
  });

  it('lists store orders via listOrdersByStore and wraps with meta', async () => {
    m.listsStoreOrders.mockReturnValue(true);
    m.listOrdersByStore.mockResolvedValue([{ id: 's-1' }]);
    const r = res();
    ordersListFork(
      req({ apiVersion: '2026-08-01', user: { sub: 's1', role: 'store', storeId: 'st1' } }),
      r,
      vi.fn(),
    );
    await vi.waitFor(() => expect(m.listOrdersByStore).toHaveBeenCalledWith('st1', expect.anything()));
    expect(r.json).toHaveBeenCalledWith({ orders: [{ id: 's-1' }], meta: { count: 1, version: '2026-08-01' } });
  });

  it('uses buyerId query for all-orders roles, else null', async () => {
    const r = res();
    ordersListFork(
      req({ apiVersion: '2026-08-01', query: { buyerId: 'b-42' }, user: { sub: 'ops1', role: 'ops' } }),
      r,
      vi.fn(),
    );
    await vi.waitFor(() => expect(m.listOrders).toHaveBeenCalledWith('b-42', expect.anything()));
    ordersListFork(req({ apiVersion: '2026-08-01', user: { sub: 'buyer1', role: 'buyer' } }), res(), vi.fn());
    await vi.waitFor(() => expect(m.listOrders).toHaveBeenCalledWith(null, expect.anything()));
  });

  it('forwards handler errors to next', async () => {
    m.listOrders.mockRejectedValue(new Error('boom'));
    const next = vi.fn();
    ordersListFork(req({ apiVersion: '2026-08-01', user: { sub: 'u', role: 'buyer' } }), res(), next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(expect.any(Error)));
  });
});