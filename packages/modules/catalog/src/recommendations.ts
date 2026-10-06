/**
 * Recommendations (CONTEXT §9) — hybrid co-purchase + popularity, the bottom
 * rung of ARCHITECTURE.md's "collaborative + content-based + popularity".
 * The Dual-Sequence ReRanker / :3020 ONNX service replaces this when it exists.
 */
import { prisma } from '@faltu/db';
import { attachAvailableStock, type CatalogServiceDeps } from './service.js';
import type { StoreProduct } from './types.js';

/** Seed orders scanned for co-purchase — keeps the IN-list bounded. */
const CO_PURCHASE_ORDER_SCAN = 200;

const PRODUCT_SELECT = {
  id: true,
  storeId: true,
  name: true,
  description: true,
  pricePaisa: true,
  category: true,
  imageUrl: true,
  brand: true,
  packSize: true,
  unit: true,
  mrpPaisa: true,
  images: true,
  variantGroupId: true,
  variantLabel: true,
  veg: true,
} as const;

interface ProductRow {
  id: string;
  storeId: string;
  name: string;
  description: string | null;
  pricePaisa: number;
  category: string | null;
  imageUrl: string | null;
  brand: string | null;
  packSize: string | null;
  unit: string | null;
  mrpPaisa: number | null;
  images: string[];
  variantGroupId: string | null;
  variantLabel: string | null;
  veg: boolean | null;
}

function toStoreProduct(p: ProductRow): StoreProduct {
  return { ...p, available: null };
}

/** Most-bought products in the store (units sold, desc), excluding given ids. */
async function popularProductIds(
  storeId: string,
  exclude: string[],
  take: number,
): Promise<string[]> {
  if (take <= 0) return [];
  const grouped = await prisma.orderItem.groupBy({
    by: ['productId'],
    where: { order: { storeId }, ...(exclude.length > 0 ? { productId: { notIn: exclude } } : {}) },
    _sum: { quantity: true },
    orderBy: { _sum: { quantity: 'desc' } },
    take,
  });
  return grouped.map((g) => g.productId);
}

/**
 * "You may also like" for a store. With `productId`: co-purchase first
 * (buyers of X also bought…), backfilled with store popularity so the shelf
 * is never empty on sparse history. Without: pure popularity.
 */
export async function listRecommendations(
  storeId: string,
  opts: { productId?: string; limit?: number } = {},
  deps: CatalogServiceDeps = {},
): Promise<StoreProduct[]> {
  const n = Math.floor(Number(opts.limit ?? 5));
  const take = Number.isFinite(n) ? Math.min(20, Math.max(1, n)) : 5;
  const rankedIds: string[] = [];

  if (opts.productId) {
    const seedItems = await prisma.orderItem.findMany({
      where: { productId: opts.productId, order: { storeId } },
      select: { orderId: true },
      orderBy: { order: { createdAt: 'desc' } },
      take: CO_PURCHASE_ORDER_SCAN,
    });
    const orderIds = [...new Set(seedItems.map((i) => i.orderId))];
    if (orderIds.length > 0) {
      const grouped = await prisma.orderItem.groupBy({
        by: ['productId'],
        where: {
          orderId: { in: orderIds },
          productId: { not: opts.productId },
          order: { storeId },
        },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take,
      });
      rankedIds.push(...grouped.map((g) => g.productId));
    }
    rankedIds.push(
      ...(await popularProductIds(storeId, [opts.productId, ...rankedIds], take - rankedIds.length)),
    );
  } else {
    rankedIds.push(...(await popularProductIds(storeId, [], take)));
  }

  if (rankedIds.length === 0) return [];
  const rows = (await prisma.product.findMany({
    where: { id: { in: rankedIds }, storeId },
    select: PRODUCT_SELECT,
  })) as ProductRow[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = rankedIds
    .map((id) => byId.get(id))
    .filter((r): r is ProductRow => r !== undefined)
    .map(toStoreProduct);
  return attachAvailableStock(storeId, ordered, deps);
}
