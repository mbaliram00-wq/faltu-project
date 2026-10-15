export function buildReorderCard(last) {
    if (last.items.length === 0)
        throw new Error('Reorder card requires items');
    return {
        kind: 'reorder',
        storeId: last.storeId,
        storeName: last.storeName ?? 'Last store',
        itemCount: last.items.reduce((n, i) => n + i.quantity, 0),
        totalPaisa: last.totalPaisa,
        items: last.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    };
}
/**
 * Pick the hero reorder source from a newest-first order list: the newest
 * DELIVERED order that has items, else the newest order with items at all,
 * else null (first session — no hero).
 */
export function pickReorderSource(orders) {
    const withItems = orders.filter((o) => (o.items?.length ?? 0) > 0);
    const delivered = withItems.find((o) => o.status === 'DELIVERED');
    return delivered ?? withItems[0] ?? null;
}
//# sourceMappingURL=reorder-card.js.map