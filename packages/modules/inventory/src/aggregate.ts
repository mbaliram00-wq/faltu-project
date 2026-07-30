/**
 * Pure aggregation of StockSlot groupBy rows into available / reserved / consumed.
 * Kept free of Prisma so unit tests do not need a database.
 */

export interface StockGroupRow {
  status: string;
  _sum: { quantity: number | null };
}

/** Sum of quantities with status AVAILABLE (missing → 0). */
export function sumAvailable(rows: StockGroupRow[]): number {
  return rows.find((r) => r.status === 'AVAILABLE')?._sum.quantity ?? 0;
}

/** Sum of quantities with status SOFT or HARD (missing → 0). */
export function sumReserved(rows: StockGroupRow[]): number {
  return rows
    .filter((r) => r.status === 'SOFT' || r.status === 'HARD')
    .reduce((s, r) => s + (r._sum.quantity ?? 0), 0);
}

/** Sum of quantities with status CONSUMED (missing → 0). */
export function sumConsumed(rows: StockGroupRow[]): number {
  return rows.find((r) => r.status === 'CONSUMED')?._sum.quantity ?? 0;
}

export function toInventoryLevel(
  storeId: string,
  productId: string,
  rows: StockGroupRow[],
): { productId: string; storeId: string; available: number; reserved: number; consumed: number } {
  return {
    productId,
    storeId,
    available: sumAvailable(rows),
    reserved: sumReserved(rows),
    consumed: sumConsumed(rows),
  };
}
