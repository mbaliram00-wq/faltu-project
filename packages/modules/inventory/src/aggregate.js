/**
 * Pure aggregation of StockSlot groupBy rows into available / reserved / consumed.
 * Kept free of Prisma so unit tests do not need a database.
 */
/** Sum of quantities with status AVAILABLE (missing → 0). */
export function sumAvailable(rows) {
    return rows.find((r) => r.status === 'AVAILABLE')?._sum.quantity ?? 0;
}
/** Sum of quantities with status SOFT or HARD (missing → 0). */
export function sumReserved(rows) {
    return rows
        .filter((r) => r.status === 'SOFT' || r.status === 'HARD')
        .reduce((s, r) => s + (r._sum.quantity ?? 0), 0);
}
/** Sum of quantities with status CONSUMED (missing → 0). */
export function sumConsumed(rows) {
    return rows.find((r) => r.status === 'CONSUMED')?._sum.quantity ?? 0;
}
export function toInventoryLevel(storeId, productId, rows) {
    return {
        productId,
        storeId,
        available: sumAvailable(rows),
        reserved: sumReserved(rows),
        consumed: sumConsumed(rows),
    };
}
//# sourceMappingURL=aggregate.js.map