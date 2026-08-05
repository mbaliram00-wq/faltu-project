/**
 * Per-version handler forks (docs/API_VERSIONING.md `orderHandlers['date']`
 * pattern). Registered on the monolith BEFORE the module routers: a fork
 * that wants the legacy behavior just calls `next()` and the module router
 * serves it; a forked version handles the request itself.
 *
 * Live forks:
 * - `GET /orders` — 2026-08-01 returns `{ orders, meta }` instead of the
 *   legacy bare array; all other versions fall through to the module router.
 */
import type { NextFunction, Request, Response } from 'express';
import { listFilter, listsAllOrders, listsStoreOrders } from '@faltu/modules/order';
import * as orderService from '@faltu/modules/order';

/** Fork decision for GET /orders by negotiated version. */
export function ordersListFork(req: Request, res: Response, next: NextFunction): void {
  const version = (req as unknown as Record<string, unknown>)['apiVersion'] as string | undefined;
  if (version !== '2026-08-01') {
    next();
    return;
  }
  void (async () => {
    try {
      const user = (req as unknown as Record<string, unknown>)['user'] as
        | { sub: string; role: string; storeId?: string }
        | undefined;
      // Same access resolution as the module route (v1 semantics, v2 shape).
      if (user && listsStoreOrders(user.role)) {
        if (!user.storeId) {
          res.json({ orders: [], meta: { count: 0, version: '2026-08-01' } });
          return;
        }
        const storeOrders = await orderService.listOrdersByStore(user.storeId, listFilter(req));
        res.json({
          orders: storeOrders,
          meta: { count: storeOrders.length, version: '2026-08-01' },
        });
        return;
      }
      const buyerId =
        user && listsAllOrders(user.role)
          ? typeof req.query['buyerId'] === 'string'
            ? req.query['buyerId']
            : null
          : user?.sub ?? null;
      const orders = await orderService.listOrders(buyerId, listFilter(req));
      res.json({
        orders,
        meta: {
          count: orders.length,
          version: '2026-08-01',
        },
      });
    } catch (err) {
      next(err);
    }
  })();
}
