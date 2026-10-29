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
import type { AuthPayload } from '@faltu/utils/auth';
import {
  canListStoreOrdersSecure,
  listFilter,
  listOrdersByStores,
  listPartnerStoreIds,
  listsAllOrders,
  listsStoreOrders,
  resolveOutletScope,
} from '@faltu/modules/order';
import * as orderService from '@faltu/modules/order';
import { forbidden } from '@faltu/utils/error';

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
        let storeIds: string[];
        if (user.role === 'partner') {
          // Keep v2 semantics aligned with the canonical route: database-owned
          // outlets only, optionally narrowed to a subset of those outlets.
          const owned = await listPartnerStoreIds(user.sub);
          const raw = req.query['storeIds'];
          const requested =
            typeof raw === 'string'
              ? raw
                  .split(',')
                  .map((id) => id.trim())
                  .filter((id) =>
                    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
                      id,
                    ),
                  )
              : null;
          storeIds = resolveOutletScope(owned, requested);
        } else {
          storeIds = user.storeId ? [user.storeId] : [];
          if (
            storeIds.length > 0 &&
            ['picker', 'packer', 'kitchen', 'manager'].includes(user.role) &&
            !(await canListStoreOrdersSecure(user as AuthPayload, storeIds[0]!))
          ) {
            throw forbidden('Active staff assignment required for this store');
          }
        }
        if (storeIds.length === 0) {
          res.json({ orders: [], meta: { count: 0, version: '2026-08-01' } });
          return;
        }
        const storeOrders = await listOrdersByStores(storeIds, listFilter(req));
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
