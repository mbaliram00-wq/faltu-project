import { listFilter, listsAllOrders, listsStoreOrders } from '@faltu/modules/order';
import * as orderService from '@faltu/modules/order';
/** Fork decision for GET /orders by negotiated version. */
export function ordersListFork(req, res, next) {
    const version = req['apiVersion'];
    if (version !== '2026-08-01') {
        next();
        return;
    }
    void (async () => {
        try {
            const user = req['user'];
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
            const buyerId = user && listsAllOrders(user.role)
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
        }
        catch (err) {
            next(err);
        }
    })();
}
//# sourceMappingURL=versioned-handlers.js.map