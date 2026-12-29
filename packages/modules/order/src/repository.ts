import { prisma, type Prisma } from '@faltu/db';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import { createHash, randomBytes } from 'node:crypto';
import type { Order, CreateOrderInput, OrderItemCustomization } from './types.js';
import { canTransition } from './state-machine.js';
import { requiredProofType } from './proof-policy.js';

/** true = open, false = closed, null = unknown store. */
export async function getStoreIntake(storeId: string) {
  return prisma.store.findUnique({
    where: { id: storeId },
    select: { isOpen: true, intakeMode: true, intakeResumeAt: true, cuisine: true },
  });
}

export async function setStoreIntake(storeId: string, mode: string, resumeAt?: string | null): Promise<boolean> {
  const isOpen = mode === 'OPEN';
  const updated = await prisma.store.updateMany({ where: { id: storeId }, data: { intakeMode: mode, isOpen, intakeResumeAt: mode === 'SCHEDULED' ? (resumeAt ? new Date(String(resumeAt)) : null) : null } });
  return updated.count === 1;
}

export async function getUserRole(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  return user?.role ?? null;
}

export async function setOrderPickerLock(orderId: string, pickerId: string): Promise<void> {
  await prisma.order.update({ where: { id: orderId }, data: { pickerId, pickerLockedAt: new Date() } });
}

export async function createPicklistIfMissing(orderId: string, storeId: string, items: { productId: string; quantity: number }[]): Promise<void> {
  const existing = await prisma.picklist.findUnique({ where: { orderId } });
  if (existing) return;
  try {
    await prisma.picklist.create({
      data: {
        orderId,
        storeId,
        items: { create: items.map((i) => ({ productId: i.productId, quantity: i.quantity })) },
      },
    });
  } catch (e) {
    // Post-transition STORE_ACCEPTED race: the winner's row is the picklist.
    if ((e as { code?: string }).code === 'P2002') return;
    throw e;
  }
}

export async function getPicklist(orderId: string) {
  return prisma.picklist.findUnique({ where: { orderId }, include: { items: true } });
}

export async function setPickItemPickedQty(itemId: string, pickedQty: number, quantity: number, reason: string | null): Promise<boolean> {
  const picked = pickedQty >= quantity;
  const updated = await prisma.picklistItem.updateMany({ where: { id: itemId }, data: { pickedQty, picked, reason } });
  return updated.count === 1;
}

/**
 * Shared read projection: line items + store anchor. The store coords/name are
 * rider navigation inputs (maps handoff); no buyer PII beyond the address the
 * store staff already handle.
 */
const ORDER_INCLUDE = {
  // product name hydrated at read time so line items render as names, not raw UUIDs
  items: { include: { product: { select: { name: true, veg: true } } } },
  store: { select: { name: true, lat: true, lng: true } },
} as const;

/**
 * Defensive normalizer for the `OrderItem.customizations` JSON column. Malformed
 * or legacy rows degrade to null rather than throwing on read.
 */
function toCustomizations(v: unknown): OrderItemCustomization[] | null {
  if (!Array.isArray(v)) return null;
  const out: OrderItemCustomization[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    if (typeof o['name'] !== 'string' || typeof o['value'] !== 'string') continue;
    out.push({
      name: o['name'],
      value: o['value'],
      ...(typeof o['pricePaisa'] === 'number' ? { pricePaisa: o['pricePaisa'] } : {}),
    });
  }
  return out.length > 0 ? out : null;
}

function toOrder(row: {
  id: string;
  buyerId: string;
  storeId: string;
  status: string;
  totalPaisa: number;
  deliveryFeePaisa?: number;
  surgeMultiplier?: number;
  surgeFeePaisa?: number;
  deliveredAt?: Date | null;
  prepStartedAt?: Date | null;
  /** Partner-declared kitchen prep minutes (null = not declared). */
  prepMinutes?: number | null;
  paymentMethod?: string;
  codDuePaisa?: number;
  codCollectedPaisa?: number;
  codStatus?: string;
  deliveryAddress?: string | null;
  /** Drop-off coordinates (null = address only). */
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  cookingInstructions?: string | null;
  noCutlery?: boolean;
  store?: { name: string; lat: number | null; lng: number | null } | null;
  createdAt: Date;
  updatedAt: Date;
  items: {
    id: string;
    productId: string;
    quantity: number;
    unitPricePaisa: number;
    substituteOfProductId?: string | null;
    customizations?: unknown;
    product?: { name: string; veg?: boolean | null } | null;
  }[];
}): Order {
  return {
    id: row.id,
    buyerId: row.buyerId,
    storeId: row.storeId,
    status: row.status as Order['status'],
    totalPaisa: row.totalPaisa,
    deliveryFeePaisa: row.deliveryFeePaisa ?? 0,
    surgeMultiplier: row.surgeMultiplier ?? 1,
    surgeFeePaisa: row.surgeFeePaisa ?? 0,
    prepStartedAt: row.prepStartedAt ? row.prepStartedAt.toISOString() : null,
    prepMinutes: row.prepMinutes ?? null,
    pickerId: (row as { pickerId?: string | null }).pickerId ?? null,
    pickerLockedAt: (row as { pickerLockedAt?: Date | null }).pickerLockedAt ?? null,
    paymentMethod: row.paymentMethod ?? 'PREPAID',
    codDuePaisa: row.codDuePaisa ?? 0,
    codCollectedPaisa: row.codCollectedPaisa ?? 0,
    codStatus: row.codStatus ?? 'NONE',
    deliveryAddress: row.deliveryAddress ?? null,
    deliveryLat: (row as { deliveryLat?: number | null }).deliveryLat ?? null,
    deliveryLng: (row as { deliveryLng?: number | null }).deliveryLng ?? null,
    cookingInstructions: row.cookingInstructions ?? null,
    noCutlery: row.noCutlery ?? false,
    store: row.store ?? null,
    items: row.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      quantity: i.quantity,
      unitPricePaisa: i.unitPricePaisa,
      substituteOfProductId: i.substituteOfProductId,
      customizations: toCustomizations(i.customizations),
      name: i.product?.name ?? null,
      veg: i.product?.veg ?? null,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Price for product in store, or null if missing / wrong store. */
export async function lookupProductPrice(productId: string, storeId: string): Promise<number | null> {
  const product = await prisma.product.findFirst({
    where: { id: productId, storeId, listed: true },
    select: { pricePaisa: true },
  });
  return product ? product.pricePaisa : null;
}

/** Server-side add-on prices per name (checkout must not trust client-sent addon prices). */
export async function lookupAddonPrices(
  storeId: string,
  productId: string,
): Promise<Map<string, number>> {
  const rows = await prisma.addon.findMany({
    where: { storeId, productId, active: true },
    select: { name: true, pricePaisa: true },
  });
  const prices = new Map<string, number>();
  for (const row of rows) {
    // Duplicate active names are ambiguous because the public request selects
    // by name. Do not let database row order choose what a buyer is charged.
    if (prices.has(row.name)) {
      throw conflict('Multiple active add-ons share the same name', {
        code: 'ADDON_CONFIGURATION_INVALID',
        storeId,
        productId,
      });
    }
    if (!Number.isSafeInteger(row.pricePaisa) || row.pricePaisa < 0) {
      throw conflict('Active add-on price is invalid', {
        code: 'ADDON_CONFIGURATION_INVALID',
        storeId,
        productId,
      });
    }
    prices.set(row.name, row.pricePaisa);
  }
  return prices;
}

export interface ProductForSubstitute {
  productId: string;
  pricePaisa: number;
  category: string | null;
  name?: string | null;
}

export async function lookupProductForSubstitute(
  productId: string,
  storeId: string,
): Promise<ProductForSubstitute | null> {
  const product = await prisma.product.findFirst({
    where: { id: productId, storeId },
    select: { id: true, pricePaisa: true, category: true, name: true },
  });
  if (!product) return null;
  return {
    productId: product.id,
    pricePaisa: product.pricePaisa,
    category: product.category,
    name: product.name,
  };
}

/** V2: same-category, price-capped candidate products for substitution suggestion. */
export async function listSubstituteCandidates(
  storeId: string,
  category: string | null,
  maxPricePaisa: number,
  excludeProductId: string,
  limit = 20,
): Promise<ProductForSubstitute[]> {
  const rows = await prisma.product.findMany({
    where: {
      storeId,
      id: { not: excludeProductId },
      category: category ?? undefined,
      pricePaisa: { lte: maxPricePaisa },
    },
    orderBy: { pricePaisa: 'asc' },
    take: limit,
    select: { id: true, pricePaisa: true, category: true },
  });
  return rows.map((r) => ({
    productId: r.id,
    pricePaisa: r.pricePaisa,
    category: r.category,
  }));
}

/** Replace the item's product in place (total unchanged — platform absorbs price delta). */
/** Append an annotated timeline event (e.g. substitution detail). */
export async function recordOrderEvent(
  orderId: string,
  status: string,
  actorId: string,
  note: string,
): Promise<void> {
  await prisma.orderEvent.create({
    data: {
      orderId,
      fromStatus: status,
      toStatus: status,
      actorId,
      note,
    },
  });
}

export type SubstitutionStockSwap = (
  tx: Prisma.TransactionClient, storeId: string, fromProductId: string,
  toProductId: string, quantity: number, holderKey: string, operationKey: string,
) => Promise<void>;

export async function applySubstitution(
  orderId: string,
  fromProductId: string,
  toProductId: string,
  unitPricePaisa: number,
  expected: {
    storeId: string;
    buyerId: string;
    pickerId: string;
    items: Pick<Order['items'][number], 'id' | 'quantity' | 'unitPricePaisa'>[];
  },
  atomic?: { swap: SubstitutionStockSwap; originalPricePaisa: number; category: string | null },
): Promise<void> {
  // Use the same Order row lock as updateOrderStatus. The initial service
  // snapshot predates inventory reservation; it cannot authorize a late write.
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
    const current = await tx.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
    if (!current) throw notFound('Order');
    const stale = () => conflict('Order changed before substitution', {
      code: 'STALE_ORDER_VERSION', orderId,
    });
    if (current.storeId !== expected.storeId || current.buyerId !== expected.buyerId ||
        current.status !== 'PICKING' || current.pickerId !== expected.pickerId) throw stale();
    const source = current.items.filter((item) => item.productId === fromProductId);
    if (source.length !== expected.items.length || source.length === 0 ||
        source.some((item) => item.substituteOfProductId !== null && item.substituteOfProductId !== undefined)) {
      throw stale();
    }
    const snapshot = (items: Pick<Order['items'][number], 'id' | 'quantity' | 'unitPricePaisa'>[]) =>
      items.map(({ id, quantity, unitPricePaisa }) => JSON.stringify([id, quantity, unitPricePaisa])).sort();
    if (JSON.stringify(snapshot(source)) !== JSON.stringify(snapshot(expected.items))) throw stale();
    if (atomic) {
      // Revalidate catalog facts under row locks before any stock movement.
      await tx.$queryRaw`SELECT "id" FROM "Product"
        WHERE "storeId" = ${current.storeId} AND "id" IN (${fromProductId}, ${toProductId})
        ORDER BY "id" FOR UPDATE`;
      const products = await tx.product.findMany({
        where: { storeId: current.storeId, id: { in: [fromProductId, toProductId] } },
        select: { id: true, pricePaisa: true, category: true },
      });
      const original = products.find(product => product.id === fromProductId);
      const replacement = products.find(product => product.id === toProductId);
      if (fromProductId === toProductId || !original || !replacement ||
          original.pricePaisa !== atomic.originalPricePaisa || replacement.pricePaisa !== unitPricePaisa ||
          original.category !== atomic.category || replacement.category !== atomic.category) throw stale();
      const quantity = source.reduce((sum, item) => sum + item.quantity, 0);
      await atomic.swap(tx, current.storeId, fromProductId, toProductId, quantity,
        current.buyerId, `${orderId}:SUBSTITUTE:${fromProductId}`);
    }
    const updated = await tx.orderItem.updateMany({
      where: { orderId, productId: fromProductId, substituteOfProductId: null },
      data: { productId: toProductId, unitPricePaisa, substituteOfProductId: fromProductId },
    });
    if (updated.count !== source.length) throw stale();
    if (atomic) {
      const delta = source.reduce((sum, item) => sum + (unitPricePaisa - item.unitPricePaisa) * item.quantity, 0);
      await tx.orderEvent.create({
        data: { orderId, fromStatus: current.status, toStatus: current.status, actorId: expected.pickerId,
          note: `Substituted ${fromProductId.slice(0, 8)} → ${toProductId.slice(0, 8)} (${delta >= 0 ? '+' : ''}${delta}p)` },
      });
    }
  });
}

export async function findOrderById(id: string): Promise<Order | null> {
  const row = await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
  if (!row) return null;
  return toOrder(row);
}

export interface OrderListFilter {
  status?: string;
  /** Stage 52: max rows (1–200, default 200). */
  limit?: number;
  /** Stage 58: skip N rows (0–10000, default 0). */
  offset?: number;
  /** Stage 87/139/201: createdAt, totalPaisa, or updatedAt sort. */
  sort?:
    | 'created_asc'
    | 'created_desc'
    | 'total_asc'
    | 'total_desc'
    | 'updated_asc'
    | 'updated_desc'
    | 'status_asc'
    | 'status_desc'
    | 'buyerId_asc'
    | 'buyerId_desc'
    | 'storeId_asc'
    | 'storeId_desc';
  /** Stage 93: totalPaisa inclusive bounds. */
  minTotalPaisa?: number;
  maxTotalPaisa?: number;
  /** Stage 103: filter by store (admin/support all-list). */
  storeId?: string;
  /** Stage 124: createdAt bounds (ISO). */
  since?: string;
  until?: string;
  /** Stage 149: status startsWith (ignored when status exact set). */
  statusPrefix?: string;
  /** Stage 171: updatedAt bounds (ISO). */
  updatedSince?: string;
  updatedUntil?: string;
  /** Stage 191: storeId startsWith (ignored when storeId set). */
  storeIdPrefix?: string;
  /** Stage 211: buyerId startsWith (admin all-list when buyerId scope null). */
  buyerIdPrefix?: string;
  /** Stage 221: status endsWith (ignored when status/statusPrefix set). */
  statusSuffix?: string;
  /** Stage 231: storeId endsWith (ignored when storeId/storeIdPrefix set). */
  storeIdSuffix?: string;
  /** Stage 241: buyerId endsWith (admin list). */
  buyerIdSuffix?: string;
  /** Stage 251: exclude one status (ignored when status set). */
  excludeStatus?: string;
  /** Stage 291: exclude status startsWith (ignored when status/excludeStatus set). */
  excludeStatusPrefix?: string;
  /** Stage 311: exclude status endsWith */
  excludeStatusSuffix?: string;
  /** Stage 331: exclude buyerId startsWith (admin all-list) */
  excludeBuyerIdPrefix?: string;
  /** Stage 351 */
  excludeBuyerIdSuffix?: string;
  /** Stage 371: status does not contain */
  excludeStatusContains?: string;
  /** Stage 431 */
  storeIdContains?: string;
  /** Stage 441 */
  buyerIdContains?: string;
  /** Stage 450 */
  statusContains?: string;
  /** Stage 451 */
  excludeStoreIdContains?: string;
  /** Stage 511 */
  excludeStoreId?: string;
  /** Stage 513 */
  excludeStoreIdPrefix?: string;
  /** Stage 514 */
  excludeStoreIdSuffix?: string;
  /** Stage 461 */
  excludeBuyerIdContains?: string;
  /** Stage 512 */
  excludeBuyerId?: string;
  /** Stage 531 */
  exactTotalPaisa?: number;
}

function listTake(filter: OrderListFilter): number {
  const n = filter.limit === undefined ? 200 : Math.floor(Number(filter.limit));
  if (!Number.isFinite(n)) return 200;
  return Math.min(200, Math.max(1, n));
}

function listSkip(filter: OrderListFilter): number {
  const n = filter.offset === undefined ? 0 : Math.floor(Number(filter.offset));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(10_000, n);
}

function listOrderBy(
  filter: OrderListFilter,
):
  | { createdAt: 'asc' | 'desc' }
  | { totalPaisa: 'asc' | 'desc' }
  | { updatedAt: 'asc' | 'desc' }
  | { status: 'asc' | 'desc' }
  | { buyerId: 'asc' | 'desc' }
  | { storeId: 'asc' | 'desc' } {
  if (filter.sort === 'created_asc') return { createdAt: 'asc' };
  if (filter.sort === 'total_asc') return { totalPaisa: 'asc' };
  if (filter.sort === 'total_desc') return { totalPaisa: 'desc' };
  if (filter.sort === 'updated_asc') return { updatedAt: 'asc' };
  if (filter.sort === 'updated_desc') return { updatedAt: 'desc' };
  if (filter.sort === 'status_asc') return { status: 'asc' };
  if (filter.sort === 'status_desc') return { status: 'desc' };
  if (filter.sort === 'buyerId_asc') return { buyerId: 'asc' };
  if (filter.sort === 'buyerId_desc') return { buyerId: 'desc' };
  if (filter.sort === 'storeId_asc') return { storeId: 'asc' };
  if (filter.sort === 'storeId_desc') return { storeId: 'desc' };
  return { createdAt: 'desc' };
}

function totalWhere(
  filter: OrderListFilter,
): { gte?: number; lte?: number } | number | undefined {
  // Stage 531
  if (filter.exactTotalPaisa !== undefined) {
    const n = Math.floor(Number(filter.exactTotalPaisa));
    if (Number.isFinite(n) && n >= 0) return n;
  }
  const w: { gte?: number; lte?: number } = {};
  if (filter.minTotalPaisa !== undefined) w.gte = filter.minTotalPaisa;
  if (filter.maxTotalPaisa !== undefined) w.lte = filter.maxTotalPaisa;
  return w.gte !== undefined || w.lte !== undefined ? w : undefined;
}

function createdWhere(
  filter: OrderListFilter,
): { gte?: Date; lte?: Date } | undefined {
  const w: { gte?: Date; lte?: Date } = {};
  if (filter.since) {
    const d = new Date(filter.since);
    if (!Number.isNaN(d.getTime())) w.gte = d;
  }
  if (filter.until) {
    const d = new Date(filter.until);
    if (!Number.isNaN(d.getTime())) w.lte = d;
  }
  return w.gte !== undefined || w.lte !== undefined ? w : undefined;
}

function updatedWhere(
  filter: OrderListFilter,
): { gte?: Date; lte?: Date } | undefined {
  const w: { gte?: Date; lte?: Date } = {};
  if (filter.updatedSince) {
    const d = new Date(filter.updatedSince);
    if (!Number.isNaN(d.getTime())) w.gte = d;
  }
  if (filter.updatedUntil) {
    const d = new Date(filter.updatedUntil);
    if (!Number.isNaN(d.getTime())) w.lte = d;
  }
  return w.gte !== undefined || w.lte !== undefined ? w : undefined;
}

/** buyerId null/undefined → all orders (admin list). */
export async function findOrdersByBuyer(
  buyerId: string | null | undefined,
  filter: OrderListFilter = {},
): Promise<Order[]> {
  const total = totalWhere(filter);
  const createdAt = createdWhere(filter);
  const updatedAt = updatedWhere(filter);
  const rows = await prisma.order.findMany({
    where: {
      ...(buyerId
        ? { buyerId }
        : filter.excludeBuyerId
          ? { buyerId: { not: filter.excludeBuyerId } }
        : filter.buyerIdPrefix
          ? { buyerId: { startsWith: filter.buyerIdPrefix } }
          : filter.buyerIdSuffix
            ? { buyerId: { endsWith: filter.buyerIdSuffix } }
            : filter.excludeBuyerIdPrefix
              ? { NOT: { buyerId: { startsWith: filter.excludeBuyerIdPrefix } } }
              : filter.excludeBuyerIdSuffix
                ? { NOT: { buyerId: { endsWith: filter.excludeBuyerIdSuffix } } }
                : filter.buyerIdContains
                  ? { buyerId: { contains: filter.buyerIdContains } }
                  : filter.excludeBuyerIdContains
                    ? { NOT: { buyerId: { contains: filter.excludeBuyerIdContains } } }
                    : {}),
      ...(filter.storeId
        ? { storeId: filter.storeId }
        : filter.excludeStoreId
          ? { storeId: { not: filter.excludeStoreId } }
        : filter.storeIdPrefix
          ? { storeId: { startsWith: filter.storeIdPrefix } }
          : filter.storeIdSuffix
            ? { storeId: { endsWith: filter.storeIdSuffix } }
            : filter.excludeStoreIdPrefix
              ? { NOT: { storeId: { startsWith: filter.excludeStoreIdPrefix } } }
              : filter.excludeStoreIdSuffix
                ? { NOT: { storeId: { endsWith: filter.excludeStoreIdSuffix } } }
            : filter.storeIdContains
              ? { storeId: { contains: filter.storeIdContains } }
              : filter.excludeStoreIdContains
                ? { NOT: { storeId: { contains: filter.excludeStoreIdContains } } }
                : {}),
      ...(filter.status
        ? { status: filter.status }
        : filter.statusPrefix
          ? { status: { startsWith: filter.statusPrefix } }
          : filter.statusSuffix
            ? { status: { endsWith: filter.statusSuffix } }
            : filter.excludeStatus
              ? { status: { not: filter.excludeStatus } }
              : filter.excludeStatusPrefix
                ? { NOT: { status: { startsWith: filter.excludeStatusPrefix } } }
                : filter.excludeStatusSuffix
                  ? { NOT: { status: { endsWith: filter.excludeStatusSuffix } } }
                  : filter.excludeStatusContains
                    ? { NOT: { status: { contains: filter.excludeStatusContains } } }
                    : filter.statusContains
                      ? { status: { contains: filter.statusContains } }
                      : {}),
      ...(total ? { totalPaisa: total } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    },
    include: ORDER_INCLUDE,
    orderBy: listOrderBy(filter),
    take: listTake(filter),
    skip: listSkip(filter),
  });
  return rows.map(toOrder);
}

export async function findOrdersByStore(
  storeId: string,
  filter: OrderListFilter = {},
): Promise<Order[]> {
  return findOrdersByStores([storeId], filter);
}

/**
 * Orders for several outlets at once — the partner board ("All Outlets",
 * Swiggy partner app): one login, many restaurants.
 */
export async function findOrdersByStores(
  storeIds: string[],
  filter: OrderListFilter = {},
): Promise<Order[]> {
  const total = totalWhere(filter);
  const createdAt = createdWhere(filter);
  const updatedAt = updatedWhere(filter);
  const rows = await prisma.order.findMany({
    where: {
      storeId: { in: storeIds },
      ...(filter.status
        ? { status: filter.status }
        : filter.statusPrefix
          ? { status: { startsWith: filter.statusPrefix } }
          : filter.statusSuffix
            ? { status: { endsWith: filter.statusSuffix } }
            : filter.excludeStatus
              ? { status: { not: filter.excludeStatus } }
              : filter.excludeStatusPrefix
                ? { NOT: { status: { startsWith: filter.excludeStatusPrefix } } }
                : filter.excludeStatusSuffix
                  ? { NOT: { status: { endsWith: filter.excludeStatusSuffix } } }
                  : filter.excludeStatusContains
                    ? { NOT: { status: { contains: filter.excludeStatusContains } } }
                    : {}),
      ...(total ? { totalPaisa: total } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    },
    include: ORDER_INCLUDE,
    orderBy: listOrderBy(filter),
    take: listTake(filter),
    skip: listSkip(filter),
  });
  return rows.map(toOrder);
}

/** Outlets a partner owns — the board scope ("All Outlets"). */
export interface StoreOrderCursorAnchor {
  id: string;
  storeId: string;
  createdAt: Date;
}

/** Resolve a cursor anchor; the service must verify it belongs to the caller's store scope. */
export async function findStoreOrderCursorAnchor(id: string): Promise<StoreOrderCursorAnchor | null> {
  return prisma.order.findUnique({
    where: { id },
    select: { id: true, storeId: true, createdAt: true },
  });
}

/**
 * Stable keyset page over the caller's already-authorized stores.
 * createdAt + id form a total order; the extra row determines hasMore.
 */
export async function findOrdersByStoresAfter(
  storeIds: string[],
  anchor: StoreOrderCursorAnchor | null,
  limit: number,
): Promise<Order[]> {
  if (storeIds.length === 0) return [];
  const pageSize = Math.min(200, Math.max(1, Math.floor(Number(limit)) || 200));
  const rows = await prisma.order.findMany({
    where: {
      storeId: { in: storeIds },
      ...(anchor ? {
        OR: [
          { createdAt: { lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { lt: anchor.id } },
        ],
      } : {}),
    },
    include: ORDER_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: pageSize + 1,
  });
  return rows.map(toOrder);
}

export async function findPartnerStoreIds(partnerId: string): Promise<string[]> {
  const stores = await prisma.store.findMany({
    where: { partnerId },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  return stores.map((s) => s.id);
}

export async function findOrderEvents(
  orderId: string,
  opts: { limit?: number; offset?: number } = {},
): Promise<
  {
    id: string;
    orderId: string;
    fromStatus: string;
    toStatus: string;
    actorId: string;
    note?: string;
    createdAt: string;
  }[]
> {
  // Stage 74: optional limit (1–200, default 100)
  const n = opts.limit === undefined ? 100 : Math.floor(Number(opts.limit));
  const take = Number.isFinite(n) ? Math.min(200, Math.max(1, n)) : 100;
  // Stage 89: optional offset
  const off = opts.offset === undefined ? 0 : Math.floor(Number(opts.offset));
  const skip = Number.isFinite(off) && off > 0 ? Math.min(10_000, off) : 0;
  const rows = await prisma.orderEvent.findMany({
    where: { orderId },
    orderBy: { createdAt: 'asc' },
    take,
    skip,
  });
  return rows.map((r) => ({
    id: r.id,
    orderId: r.orderId,
    fromStatus: r.fromStatus,
    toStatus: r.toStatus,
    actorId: r.actorId,
    note: r.note ?? undefined,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function countFailedDeliveries(orderId: string): Promise<number> {
  return prisma.orderEvent.count({
    where: { orderId, toStatus: 'FAILED_DELIVERY' },
  });
}

export async function createOrder(
  input: CreateOrderInput,
  items: { productId: string; quantity: number; unitPricePaisa: number }[],
  totalPaisa: number,
  appliedDeliveryFeePaisa: number,
  idempotency?: { key: string; payloadHash: string; claimId: string },
  menuStore = false,
): Promise<Order> {
  const method = input.paymentMethod === 'COD' ? 'COD' : 'PREPAID';
  const data = {
      buyerId: input.buyerId,
      storeId: input.storeId,
      totalPaisa,
      // Persist the fee actually charged (0 when free-delivery threshold hit).
      deliveryFeePaisa: appliedDeliveryFeePaisa,
      surgeMultiplier: input.surgeMultiplier ?? 1,
      surgeFeePaisa: Math.min(input.surgeFeePaisa ?? 0, appliedDeliveryFeePaisa),
      deviceId: input.deviceId,
      deliveryAddress: input.deliveryAddress,
      // Drop-off coordinates — the travel-time input for scoring + live ETA.
      deliveryLat: input.deliveryLat ?? null,
      deliveryLng: input.deliveryLng ?? null,
      // Zomato parity: buyer kitchen note + cutlery preference travel with the order.
      cookingInstructions: input.cookingInstructions ?? null,
      noCutlery: input.noCutlery ?? false,
      paymentMethod: method,
      codDuePaisa: method === 'COD' ? totalPaisa : 0,
      codStatus: method === 'COD' ? 'UNPAID' : 'NONE',
      items: { create: items },
  };

  // Order and request-key pointer must commit together. A crash between two
  // independent writes otherwise permits a second order on stale-key replay.
  const row = idempotency || menuStore
    ? await prisma.$transaction(async (tx) => {
        if (menuStore) {
          // A kitchen can withdraw a dish between pricing and insertion. Lock
          // only the requested dishes until the order and claim commit.
          const ids = [...new Set(items.map(item => item.productId))];
          const listed = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Product"
            WHERE "storeId" = ${input.storeId} AND "id" = ANY(${ids}::text[]) AND "listed"
            ORDER BY "id" FOR SHARE`;
          if (listed.length !== ids.length) {
            const current = new Set(listed.map(row => row.id));
            throw conflict('A dish is no longer available', {
              code: 'PRODUCT_NOT_AVAILABLE', storeId: input.storeId,
              productId: ids.find(id => !current.has(id)),
            });
          }
        }
        const created = await tx.order.create({ data, include: ORDER_INCLUDE });
        if (!idempotency) return created;
        const linked = await tx.orderCreationIdempotency.updateMany({
          where: {
            buyerId: input.buyerId,
            key: idempotency.key,
            payloadHash: idempotency.payloadHash,
            id: idempotency.claimId,
            orderId: null,
          },
          data: { orderId: created.id },
        });
        if (linked.count !== 1) {
          throw conflict('Order creation claim was lost; retry the original Idempotency-Key', {
            code: 'ORDER_CREATION_CLAIM_LOST',
          });
        }
        return created;
      })
    : await prisma.order.create({ data, include: ORDER_INCLUDE });
  return toOrder(row);
}

export const HIGH_VALUE_THRESHOLD_PAISA = 50_000;

export type AssignmentClaim = (
  tx: Pick<Prisma.TransactionClient, 'dispatchAssignment' | 'dispatchOffer'>,
) => Promise<void>;

export async function updateOrderStatus(
  id: string,
  status: string,
  actorId: string,
  opts: {
    note?: string;
    claimPicker?: boolean;
    prepMinutes?: number;
    handoverCode?: string;
    requirePickupHandover?: boolean;
    expectedStatus?: string;
    claimAssignment?: AssignmentClaim;
  } = {},
): Promise<Order | null> {
  const [row] = await prisma.$transaction(async (tx) => {
    // Serialize lifecycle writes with pending post-checkout mutations. The
    // matching add-items transaction locks this same Order row before it
    // creates its durable intent, so neither operation can pass a stale check.
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
    const current = await tx.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!current) return [null];
    if (opts.expectedStatus !== undefined && current.status !== opts.expectedStatus) {
      throw conflict('Stale order status', {
        code: 'STALE_ORDER_VERSION',
        orderId: id,
        expectedStatus: opts.expectedStatus,
        actualStatus: current.status,
      });
    }
    const assigning = current.status === 'PACKED' && status === 'ASSIGNED';
    if (!canTransition(current.status, status) || (opts.claimAssignment && !assigning)) {
      throw conflict('Invalid order transition', {
        code: 'INVALID_ORDER_TRANSITION',
        fromStatus: current.status,
        toStatus: status,
      });
    }
    // P0 security: the server — not the app — decides whether a delivery may
    // close. Every DELIVERED path (PATCH /status, ops tooling, proof submit)
    // goes through this transaction, so a proof-less completion is rejected
    // even if a client skips its own guard. Proof from RETURN_REQUESTED is not
    // required: that order was already delivered once.
    if (status === 'DELIVERED' && current.status === 'IN_TRANSIT') {
      const proof = await tx.deliveryProof.findUnique({ where: { orderId: id } });
      if (!proof || proof.status !== 'VERIFIED') {
        throw conflict('Verified delivery proof required before DELIVERED', {
          code: 'PROOF_REQUIRED',
        });
      }
      // Policy: COD and high-value orders require an OTP proof specifically.
      // A self-attested PHOTO/SIGNATURE may not close them.
      const required = requiredProofType(current as unknown as Order);
      if (required === 'OTP' && proof.type !== 'OTP') {
        throw conflict('OTP proof required before DELIVERED for this order', {
          code: 'PROOF_TYPE_MISMATCH',
          required: 'OTP',
          provided: proof.type,
        });
      }
    }
    // P1: pickup handover gate (flag-gated, off by default — no order is blocked
    // until the feature is enabled for the store).
    if (
      status === 'PICKED_UP' &&
      current.status === 'ASSIGNED' &&
      opts.requirePickupHandover
    ) {
      const now = new Date();
      const redeemed = await tx.pickupHandover.updateMany({
        where: {
          orderId: id,
          code: hashHandoverCode(id, opts.handoverCode ?? ''),
          redeemedAt: null,
          expiresAt: { gt: now },
        },
        data: { riderId: actorId, redeemedAt: now },
      });
      if (redeemed.count === 0) {
        const any = await tx.pickupHandover.findUnique({ where: { orderId: id } });
        if (!any) {
          throw badRequest('Pickup handover code required', { code: 'PICKUP_HANDOVER_REQUIRED' });
        }
        if (any.redeemedAt) {
          throw conflict('Pickup handover code already used', { code: 'PICKUP_HANDOVER_USED' });
        }
        if (any.expiresAt <= now) {
          throw conflict('Pickup handover code expired', { code: 'PICKUP_HANDOVER_EXPIRED' });
        }
        throw conflict('Invalid pickup handover code', { code: 'PICKUP_HANDOVER_INVALID' });
      }
    }
    // Add-items has stock and payment effects outside this transaction.
    // Do not let the order advance while its durable mutation is incomplete;
    // the buyer must retry the same key so the saga can finish or compensate.
    // This is a mandatory safety gate. A missing generated Prisma delegate or
    // failed query must abort the transaction, never silently allow fulfilment.
    const pendingAddItems = await tx.orderMutationIdempotency.findFirst({
      where: {
        orderId: id,
        state: { notIn: ['COMPLETED', 'FAILED'] },
      },
      select: { id: true, state: true },
    });
    if (pendingAddItems) {
      throw conflict('An add-items request must be recovered before the order can transition', {
        code: 'ADD_ITEMS_RECOVERY_REQUIRED',
        mutationState: pendingAddItems.state,
      });
    }
    const expected = current.version ?? 0;
    const now = new Date();
    const stampDelivered = status === 'DELIVERED' && current.status !== 'DELIVERED';
    const stampPrep = status === 'PICKING' && !current.prepStartedAt;
    const stampPickedUp = status === 'PICKED_UP' && !current.pickedUpAt;
    // ETERNAL_SPLIT: opted out by the caller on a menu store. Absent → claimed
    // (stocked store behaviour), so other callers are unchanged.
    const claimPick = status === 'PICKING' && !current.pickerId && opts.claimPicker !== false;
    // Kitchen prep minutes are declared once, on acceptance. A later
    // STORE_ACCEPTED (impossible via the machine) cannot overwrite it.
    const claimPrep = status === 'STORE_ACCEPTED' && current.prepMinutes == null;
    const cas = await tx.order.updateMany({
      where: { id, version: expected, status: opts.expectedStatus ?? current.status, ...(claimPick ? { pickerId: null } : {}) },
      data: {
        status,
        version: { increment: 1 },
        ...(stampDelivered ? { deliveredAt: now } : {}),
        ...(stampPrep ? { prepStartedAt: now } : {}),
        ...(stampPickedUp ? { pickedUpAt: now } : {}),
        ...(claimPrep && opts.prepMinutes != null ? { prepMinutes: opts.prepMinutes } : {}),
        ...(claimPick ? { pickerId: actorId, pickerLockedAt: now } : {}),
      },
    });
    if (cas.count === 0) {
      throw conflict('Stale order version', { code: 'STALE_ORDER_VERSION', orderId: id });
    }
    if (assigning) {
      // New dispatch writes join this transaction. Recovery may already have
      // a persisted assignment, but every caller must have an active rider.
      await opts.claimAssignment?.({
        dispatchAssignment: tx.dispatchAssignment,
        dispatchOffer: tx.dispatchOffer,
      });
      const assignment = await tx.dispatchAssignment.findUnique({
        where: { orderId: id },
        select: { status: true, riderId: true },
      });
      if (assignment?.status !== 'ASSIGNED' || !assignment.riderId?.trim()) {
        throw conflict('Active rider assignment required', { code: 'ASSIGNMENT_REQUIRED' });
      }
    }
    await tx.orderEvent.create({
      data: { orderId: id, fromStatus: current.status, toStatus: status, actorId, note: opts.note },
    });
    return [{
      ...current,
      status,
      version: expected + 1,
      deliveredAt: stampDelivered ? now : current.deliveredAt,
      prepStartedAt: stampPrep ? now : current.prepStartedAt,
    }];
  });
  if (!row) return null;
  return toOrder(row);
}

/** Time when order first reached PAYMENT_CONFIRMED (null if never). */
export async function findPaymentConfirmedAt(orderId: string): Promise<Date | null> {
  const ev = await prisma.orderEvent.findFirst({
    where: { orderId, toStatus: 'PAYMENT_CONFIRMED' },
    orderBy: { createdAt: 'asc' },
  });
  return ev?.createdAt ?? null;
}

/** Time when order first reached DELIVERED (null if never). */
export async function findDeliveredAt(orderId: string): Promise<Date | null> {
  const ev = await prisma.orderEvent.findFirst({
    where: { orderId, toStatus: 'DELIVERED' },
    orderBy: { createdAt: 'asc' },
  });
  return ev?.createdAt ?? null;
}

/**
 * Orders still at PAYMENT_CONFIRMED whose acceptance clock started before
 * `olderThan` (first PAYMENT_CONFIRMED OrderEvent). The sweep cancels these.
 * Oldest first so a backlog drains in arrival order.
 */
/**
 * Real per-buyer order counts for a store (partner ordinals — no window
 * approximation). One groupBy, so the ticket list stays a single round-trip.
 */
export async function buyerOrderCounts(
  storeId: string,
  buyerIds: string[],
): Promise<Record<string, number>> {
  if (buyerIds.length === 0) return {};
  const grouped = await prisma.order.groupBy({
    by: ['buyerId'],
    where: { storeId, buyerId: { in: buyerIds } },
    _count: { _all: true },
  });
  const out: Record<string, number> = {};
  for (const row of grouped) out[row.buyerId] = row._count._all;
  return out;
}

/**
 * Window bestsellers for Spark ("what's my top dish?"): summed paid-line
 * quantities per product, at most `take` rows. Revenue per dish stays out —
 * prisma groupBy cannot multiply unit×qty; money lives on the report.
 */
export async function topProducts(
  storeId: string,
  days: number,
  take: number,
): Promise<{ productId: string; name: string | null; qty: number }[]> {
  const since = new Date(Date.now() - days * 86_400_000);
  const grouped = await prisma.orderItem.groupBy({
    by: ['productId'],
    where: {
      order: {
        storeId,
        createdAt: { gte: since },
        status: { notIn: ['CANCELLED', 'RETURNED', 'PENDING_PAYMENT'] },
      },
    },
    _sum: { quantity: true },
  });
  const ranked = grouped
    .filter((g) => (g._sum.quantity ?? 0) > 0)
    .sort((a, b) => (b._sum.quantity ?? 0) - (a._sum.quantity ?? 0))
    .slice(0, take);
  if (ranked.length === 0) return [];
  const names = await prisma.product.findMany({
    where: { id: { in: ranked.map((r) => r.productId) } },
    select: { id: true, name: true },
  });
  const nameById = new Map(names.map((p) => [p.id, p.name]));
  return ranked.map((r) => ({
    productId: r.productId,
    name: nameById.get(r.productId) ?? null,
    qty: r._sum.quantity ?? 0,
  }));
}

export async function listUnacceptedOrderIds(olderThan: Date, take: number): Promise<string[]> {
  const rows = await prisma.order.findMany({
    where: {
      status: 'PAYMENT_CONFIRMED',
      events: { some: { toStatus: 'PAYMENT_CONFIRMED', createdAt: { lt: olderThan } } },
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take,
  });
  return rows.map((r) => r.id);
}

export interface AddItemsMutationRecord {
  id: string;
  orderId: string;
  buyerId: string;
  key: string;
  payloadHash: string;
  state: string;
  stockOperationKey: string;
  pricedLines: unknown;
  baseTotalPaisa: number;
  addTotalPaisa: number;
  windowMsRemaining: number;
  expiresAt: Date;
  paymentAmountPaisa: number | null;
  lastErrorCode: string | null;
}

export async function findAddItemsMutation(
  orderId: string,
  buyerId: string,
  key: string,
): Promise<AddItemsMutationRecord | null> {
  return prisma.orderMutationIdempotency.findUnique({
    where: { orderId_buyerId_key: { orderId, buyerId, key } },
  }) as Promise<AddItemsMutationRecord | null>;
}

/**
 * Find the oldest unfinished add-items saga for an order. A new request key
 * must not start while a prior key is recoverable: after a crashed worker's
 * lease expires, only that original key may resume the mutation.
 */
export async function findPendingAddItemsMutation(
  orderId: string,
): Promise<AddItemsMutationRecord | null> {
  return prisma.orderMutationIdempotency.findFirst({
    where: { orderId, state: { notIn: ['COMPLETED', 'FAILED'] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  }) as Promise<AddItemsMutationRecord | null>;
}

/** Acquire one per-order lease; expired leases are reclaimable after a crash. */
export async function acquireOrderMutationLease(
  orderId: string,
  leaseToken: string,
  now: Date,
  leaseMs: number,
): Promise<boolean> {
  await prisma.orderMutationLease.upsert({
    where: { orderId },
    create: { orderId, leaseToken: null, leaseUntil: null },
    update: {},
  });
  const claimed = await prisma.orderMutationLease.updateMany({
    where: {
      orderId,
      OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
    },
    data: { leaseToken, leaseUntil: new Date(now.getTime() + leaseMs) },
  });
  return claimed.count === 1;
}

export async function renewOrderMutationLease(
  orderId: string,
  leaseToken: string,
  now: Date,
  leaseMs: number,
): Promise<boolean> {
  const renewed = await prisma.orderMutationLease.updateMany({
    where: { orderId, leaseToken, leaseUntil: { gt: now } },
    data: { leaseUntil: new Date(now.getTime() + leaseMs) },
  });
  return renewed.count === 1;
}

export async function releaseOrderMutationLease(orderId: string, leaseToken: string): Promise<void> {
  await prisma.orderMutationLease.updateMany({
    where: { orderId, leaseToken },
    data: { leaseToken: null, leaseUntil: null },
  });
}

/**
 * PostgreSQL Int32 is authoritative for Order.totalPaisa, COD due, and
 * OrderMutationIdempotency money fields. Validate before reserving stock,
 * updating a payment ledger, or appending order lines.
 */
export const MAX_PERSISTED_ORDER_PAISA = 2_147_483_647;

export function assertAddItemsMoneyWithinBounds(basePaisa: number, addedPaisa: number): void {
  if (!Number.isSafeInteger(basePaisa) || basePaisa < 0 ||
      !Number.isSafeInteger(addedPaisa) || addedPaisa < 0 ||
      basePaisa > MAX_PERSISTED_ORDER_PAISA ||
      addedPaisa > MAX_PERSISTED_ORDER_PAISA ||
      basePaisa + addedPaisa > MAX_PERSISTED_ORDER_PAISA) {
    throw conflict('Add-items amount exceeds persistable order limit', {
      code: 'ADD_ITEMS_TOTAL_OUT_OF_RANGE',
    });
  }
}

export async function createAddItemsMutation(input: {
  orderId: string;
  leaseToken: string;
  buyerId: string;
  key: string;
  payloadHash: string;
  stockOperationKey: string;
  pricedLines: {
    productId: string;
    quantity: number;
    unitPricePaisa: number;
    customizations?: { name: string; value: string; pricePaisa?: number }[];
  }[];
  baseTotalPaisa: number;
  addTotalPaisa: number;
  windowMsRemaining: number;
  expiresAt: Date;
}): Promise<AddItemsMutationRecord> {
  assertAddItemsMoneyWithinBounds(input.baseTotalPaisa, input.addTotalPaisa);
  return prisma.$transaction(async (tx) => {
    const { leaseToken, ...mutationInput } = input;
    // Lock the same durable order row as updateOrderStatus. Whichever
    // transaction wins establishes the only safe order: either the mutation
    // intent commits first and blocks the transition, or the transition commits
    // first and this insert sees the new (non-payable) state.
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${input.orderId} FOR UPDATE`;

    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      select: { buyerId: true, status: true, totalPaisa: true },
    });
    if (!order || order.buyerId !== input.buyerId) throw notFound('Order');
    if (order.status !== 'PAYMENT_CONFIRMED' && order.status !== 'STORE_ACCEPTED') {
      throw conflict('Order is no longer eligible for add-items', {
        code: 'ADD_ITEMS_INVALID_STATUS',
        status: order.status,
      });
    }
    if (order.totalPaisa !== input.baseTotalPaisa) {
      throw conflict('Order total changed before add-items intent was committed', {
        code: 'ADD_ITEMS_BASE_TOTAL_CHANGED',
        expectedTotalPaisa: input.baseTotalPaisa,
        actualTotalPaisa: order.totalPaisa,
      });
    }

    // The lease row is the fencing authority. Lock and validate it in the
    // same transaction as intent creation so an expired worker cannot persist
    // a new intent after another worker has reclaimed the order.
    const leaseRows = await tx.$queryRaw<{
      leaseToken: string | null;
      leaseUntil: Date | null;
    }[]>`SELECT "leaseToken", "leaseUntil"
        FROM "OrderMutationLease"
        WHERE "orderId" = ${input.orderId}
        FOR UPDATE`;
    const lease = leaseRows[0];
    if (!lease || lease.leaseToken !== leaseToken || !lease.leaseUntil || lease.leaseUntil <= new Date()) {
      throw conflict('Add-items worker lost its order mutation lease; retry with the same key', {
        code: 'ADD_ITEMS_LEASE_LOST',
        retryWithSameIdempotencyKey: true,
      });
    }

    const existing = await tx.orderMutationIdempotency.findUnique({
      where: {
        orderId_buyerId_key: {
          orderId: input.orderId,
          buyerId: input.buyerId,
          key: input.key,
        },
      },
    });
    if (existing) {
      if (existing.payloadHash !== input.payloadHash) {
        throw conflict('Idempotency-Key reused with a different add-items payload', {
          code: 'IDEMPOTENCY_KEY_CONFLICT',
        });
      }
      return existing as AddItemsMutationRecord;
    }

    const pending = await tx.orderMutationIdempotency.findFirst({
      where: { orderId: input.orderId, state: { notIn: ['COMPLETED', 'FAILED'] } },
    });
    if (pending) {
      throw conflict('Another add-items mutation must be recovered before creating a new intent', {
        code: 'ADD_ITEMS_RECOVERY_REQUIRED',
        retryWithSameIdempotencyKey: true,
      });
    }

    const row = await tx.orderMutationIdempotency.create({
      data: {
        ...mutationInput,
        pricedLines: input.pricedLines as never,
        state: 'PREPARED',
      },
    });
    return row as AddItemsMutationRecord;
  });
}

type AddItemsMutationExpectedState = 'PREPARED' | 'STOCK_RESERVED' | 'COMPENSATING';
type AddItemsMutationNextState = 'STOCK_RESERVED' | 'PAYMENT_UPDATED' | 'COMPENSATING' | 'FAILED';

export async function updateAddItemsMutationState(
  mutationId: string,
  state: AddItemsMutationNextState,
  options: { paymentAmountPaisa?: number | null; lastErrorCode?: string | null },
  guard: { orderId: string; leaseToken: string; expectedState: AddItemsMutationExpectedState },
): Promise<AddItemsMutationRecord> {
  const allowed: Record<AddItemsMutationExpectedState, readonly AddItemsMutationNextState[]> = {
    PREPARED: ['STOCK_RESERVED'],
    STOCK_RESERVED: ['PAYMENT_UPDATED', 'COMPENSATING'],
    COMPENSATING: ['FAILED'],
  };
  if (!allowed[guard.expectedState].includes(state)) {
    throw conflict('Invalid add-items mutation state transition', {
      code: 'ADD_ITEMS_INVALID_TRANSITION',
      fromState: guard.expectedState,
      toState: state,
    });
  }

  return prisma.$transaction(async (tx) => {
    // Row-lock the lease while validating it and changing the mutation row.
    // A replacement worker cannot claim the expired lease between these steps.
    const leaseRows = await tx.$queryRaw<{
      leaseToken: string | null;
      leaseUntil: Date | null;
    }[]>`SELECT "leaseToken", "leaseUntil"
        FROM "OrderMutationLease"
        WHERE "orderId" = ${guard.orderId}
        FOR UPDATE`;
    const lease = leaseRows[0];
    if (!lease || lease.leaseToken !== guard.leaseToken || !lease.leaseUntil || lease.leaseUntil <= new Date()) {
      throw conflict('Add-items worker lost its order mutation lease; retry with the same key', {
        code: 'ADD_ITEMS_LEASE_LOST',
        retryWithSameIdempotencyKey: true,
      });
    }

    const updated = await tx.orderMutationIdempotency.updateMany({
      where: { id: mutationId, orderId: guard.orderId, state: guard.expectedState },
      data: {
        state,
        ...(options.paymentAmountPaisa !== undefined ? { paymentAmountPaisa: options.paymentAmountPaisa } : {}),
        ...(options.lastErrorCode !== undefined ? { lastErrorCode: options.lastErrorCode } : {}),
      },
    });
    if (updated.count !== 1) {
      const current = await tx.orderMutationIdempotency.findUnique({
        where: { id: mutationId },
        select: { state: true },
      });
      if (!current) throw notFound('Order mutation');
      throw conflict('Add-items mutation advanced in another worker; retry with the same key', {
        code: 'ADD_ITEMS_RECOVERY_REQUIRED',
        expectedState: guard.expectedState,
        actualState: current.state,
        retryWithSameIdempotencyKey: true,
      });
    }

    const row = await tx.orderMutationIdempotency.findUnique({ where: { id: mutationId } });
    if (!row) throw notFound('Order mutation');
    return row as AddItemsMutationRecord;
  });
}

/**
 * Reject an intent only while it is still PREPARED, before any stock effect.
 * The conditional update prevents a stale worker from overwriting progress.
 */
export async function failPreparedAddItemsMutation(
  mutationId: string,
  lastErrorCode: string,
  guard: { orderId: string; leaseToken: string },
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const leaseRows = await tx.$queryRaw<{
      leaseToken: string | null;
      leaseUntil: Date | null;
    }[]>`SELECT "leaseToken", "leaseUntil"
        FROM "OrderMutationLease"
        WHERE "orderId" = ${guard.orderId}
        FOR UPDATE`;
    const lease = leaseRows[0];
    if (!lease || lease.leaseToken !== guard.leaseToken || !lease.leaseUntil || lease.leaseUntil <= new Date()) {
      throw conflict('Add-items worker lost its order mutation lease; retry with the same key', {
        code: 'ADD_ITEMS_LEASE_LOST',
        retryWithSameIdempotencyKey: true,
      });
    }
    const updated = await tx.orderMutationIdempotency.updateMany({
      where: { id: mutationId, orderId: guard.orderId, state: 'PREPARED' },
      data: { state: 'FAILED', lastErrorCode },
    });
    return updated.count === 1;
  });
}

/**
 * Commit the order lines/total and COMPLETED idempotency state in one
 * PostgreSQL transaction. A retry can therefore never append the same request
 * twice, even when the HTTP response is lost after COMMIT.
 */
export async function appendOrderItemsForMutation(
  orderId: string,
  mutationId: string,
  leaseToken: string,
): Promise<Order | null> {
  const row = await prisma.$transaction(async (tx) => {
    const mutation = await tx.orderMutationIdempotency.findUnique({ where: { id: mutationId } });
    if (!mutation) throw notFound('Order mutation');
    // Serialize this aggregate write with lifecycle changes and COD collection.
    // COD collection uses Order.version CAS; the lock plus version increment below
    // forces a collector holding a stale due/version snapshot to retry.
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
    const current = await tx.order.findUnique({
      where: { id: orderId },
      include: ORDER_INCLUDE,
    });
    if (!current) return null;
    if (mutation.orderId !== orderId) throw conflict('Order mutation scope mismatch', { code: 'ORDER_MUTATION_SCOPE_MISMATCH' });
    const leaseRows = await tx.$queryRaw<{
      leaseToken: string | null;
      leaseUntil: Date | null;
    }[]>`SELECT "leaseToken", "leaseUntil"
        FROM "OrderMutationLease"
        WHERE "orderId" = ${orderId}
        FOR UPDATE`;
    const lease = leaseRows[0];
    if (!lease || lease.leaseToken !== leaseToken || !lease.leaseUntil || lease.leaseUntil <= new Date()) {
      throw conflict('Add-items worker lost its order mutation lease; retry with the same key', {
        code: 'ADD_ITEMS_LEASE_LOST',
        retryWithSameIdempotencyKey: true,
      });
    }
    if (mutation.state === 'COMPLETED') return current;
    // Claim the append inside the same transaction as the line/total writes.
    // A lease expiry may let a second worker enter, but only one transaction
    // can move PAYMENT_UPDATED → COMMITTING and append the lines.
    const claim = await tx.orderMutationIdempotency.updateMany({
      where: { id: mutationId, state: 'PAYMENT_UPDATED' },
      data: { state: 'COMMITTING' },
    });
    if (claim.count === 0) {
      const latest = await tx.orderMutationIdempotency.findUnique({ where: { id: mutationId } });
      if (latest?.state === 'COMPLETED') {
        return tx.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
      }
      throw conflict('Another worker is finalizing this add-items request', {
        code: 'ADD_ITEMS_IN_PROGRESS',
        retryWithSameIdempotencyKey: true,
      });
    }
    if (current.totalPaisa !== mutation.baseTotalPaisa) {
      throw conflict('Order total changed while add-items was pending', {
        code: 'ADD_ITEMS_BASE_TOTAL_CHANGED',
        expectedTotalPaisa: mutation.baseTotalPaisa,
        actualTotalPaisa: current.totalPaisa,
      });
    }
    if (current.status !== 'PAYMENT_CONFIRMED' && current.status !== 'STORE_ACCEPTED') {
      throw conflict('Order left the add-items window while mutation was pending', {
        code: 'ADD_ITEMS_INVALID_STATUS',
        status: current.status,
      });
    }

    // Keep both order total and COD due inside schema integer-paisa bounds.
    // A previously persisted mutation must not force an unrepresentable final
    // update after stock or payment effects have occurred.
    assertAddItemsMoneyWithinBounds(current.totalPaisa, mutation.addTotalPaisa);
    if (current.paymentMethod === 'COD') {
      assertAddItemsMoneyWithinBounds(current.codDuePaisa, mutation.addTotalPaisa);
    }

    const pricedLines = mutation.pricedLines as {
      productId: string;
      quantity: number;
      unitPricePaisa: number;
      customizations?: { name: string; value: string; pricePaisa?: number }[];
    }[];
    const groupedLines = new Map<string, (typeof pricedLines)[number] & { quantity: number }>();
    for (const line of pricedLines) {
      const identity = JSON.stringify({
        productId: line.productId,
        unitPricePaisa: line.unitPricePaisa,
        customizations: line.customizations ?? [],
      });
      const previous = groupedLines.get(identity);
      groupedLines.set(identity, {
        ...line,
        quantity: (previous?.quantity ?? 0) + line.quantity,
      });
    }
    for (const line of groupedLines.values()) {
      const customizationIdentity = JSON.stringify(line.customizations ?? []);
      const existing = current.items.find((item) =>
        item.productId === line.productId &&
        item.unitPricePaisa === line.unitPricePaisa &&
        JSON.stringify(item.customizations ?? []) === customizationIdentity,
      );
      if (existing) {
        await tx.orderItem.update({
          where: { id: existing.id },
          data: { quantity: existing.quantity + line.quantity },
        });
      } else {
        await tx.orderItem.create({
          data: {
            orderId,
            productId: line.productId,
            quantity: line.quantity,
            unitPricePaisa: line.unitPricePaisa,
            customizations: line.customizations ?? undefined,
          },
        });
      }
    }

    const isCodOrder = current.paymentMethod === 'COD';
    const nextCodDuePaisa = current.codDuePaisa + mutation.addTotalPaisa;
    const codCollectionNeedsReconciliation = [
      'FAILED',
      'PENDING',
      'RECONCILIATION_REQUIRED',
    ].includes(current.codStatus);
    const nextCodStatus = !isCodOrder || codCollectionNeedsReconciliation
      ? undefined
      : current.codCollectedPaisa >= nextCodDuePaisa
        ? 'PAID'
        : current.codCollectedPaisa > 0
          ? 'PARTIAL'
          : 'UNPAID';

    const updated = await tx.order.update({
      where: { id: orderId },
      data: {
        totalPaisa: current.totalPaisa + mutation.addTotalPaisa,
        version: { increment: 1 },
        ...(isCodOrder
          ? {
              codDuePaisa: nextCodDuePaisa,
              ...(nextCodStatus ? { codStatus: nextCodStatus } : {}),
            }
          : {}),
      },
      include: ORDER_INCLUDE,
    });
    await tx.orderMutationIdempotency.update({
      where: { id: mutationId },
      data: { state: 'COMPLETED', lastErrorCode: null },
    });
    return updated;
  });
  return row ? toOrder(row) : null;
}

/**
 * Append or merge line items and bump totalPaisa.
 * pricedLines must already include unitPricePaisa.
 */
export async function appendOrderItems(
  orderId: string,
  pricedLines: {
    productId: string;
    quantity: number;
    unitPricePaisa: number;
    customizations?: { name: string; value: string; pricePaisa?: number }[];
  }[],
  addTotalPaisa: number,
): Promise<Order | null> {
  const row = await prisma.$transaction(async (tx) => {
    const current = await tx.order.findUnique({
      where: { id: orderId },
      include: ORDER_INCLUDE,
    });
    if (!current) return null;

    for (const line of pricedLines) {
      const existing = current.items.find((i) => i.productId === line.productId);
      if (existing) {
        await tx.orderItem.update({
          where: { id: existing.id },
          data: { quantity: existing.quantity + line.quantity },
        });
      } else {
        await tx.orderItem.create({
          data: {
            orderId,
            productId: line.productId,
            quantity: line.quantity,
            unitPricePaisa: line.unitPricePaisa,
            customizations: line.customizations ?? undefined,
          },
        });
      }
    }

    return tx.order.update({
      where: { id: orderId },
      data: { totalPaisa: current.totalPaisa + addTotalPaisa },
      include: ORDER_INCLUDE,
    });
  });
  return row ? toOrder(row) : null;
}

export function hashHandoverCode(orderId: string, code: string): string {
  return createHash('sha256').update(`${orderId}:handover:${code}`).digest('hex');
}

export function generateHandoverCode(): string {
  // Cryptographically secure source; Math.random() is predictable.
  const bytes = randomBytes(6);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += alphabet[bytes[i]! % alphabet.length];
  return out;
}

/* ── Delivery proof (Phase 4) ─────────────────────────────────────────── */

export interface DeliveryProofRow {
  id: string;
  orderId: string;
  riderId: string;
  type: string;
  status: string;
  attempts: number;
  otpHash: string | null;
  photoUrl: string | null;
  verifiedAt: string | null;
  createdAt: string;
  requestedAt?: string | null;
  expiresAt?: string | null;
  requestedNonce?: string | null;
}

function toProof(row: {
  id: string;
  orderId: string;
  riderId: string;
  type: string;
  status: string;
  attempts: number;
  otpHash: string | null;
  photoUrl: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
  requestedAt?: Date | null;
  expiresAt?: Date | null;
  requestedNonce?: string | null;
}): DeliveryProofRow {
  return {
    id: row.id,
    orderId: row.orderId,
    riderId: row.riderId,
    type: row.type,
    status: row.status,
    attempts: row.attempts,
    otpHash: row.otpHash,
    photoUrl: row.photoUrl,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    requestedAt: row.requestedAt ? row.requestedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    requestedNonce: row.requestedNonce ?? null,
  };
}

export async function getDeliveryProof(orderId: string): Promise<DeliveryProofRow | null> {
  const row = await prisma.deliveryProof.findUnique({ where: { orderId } });
  return row ? toProof(row) : null;
}

/** Create or reset the proof challenge for an order. */
export async function upsertDeliveryProof(input: {
  orderId: string;
  riderId: string;
  type: string;
  otpHash?: string | null;
  requestedNonce?: string | null;
  expiresAt?: Date | null;
  /** When true, reset the brute-force attempt counter (only on a fresh challenge). */
  resetAttempts?: boolean;
}): Promise<DeliveryProofRow> {
  const row = await prisma.deliveryProof.upsert({
    where: { orderId: input.orderId },
    create: {
      orderId: input.orderId,
      riderId: input.riderId,
      type: input.type,
      status: 'PENDING',
      otpHash: input.otpHash ?? null,
      requestedNonce: input.requestedNonce ?? null,
      requestedAt: input.requestedNonce ? new Date() : null,
      expiresAt: input.expiresAt ?? null,
      attempts: 0,
      verifiedAt: null,
    },
    update: {
      riderId: input.riderId,
      type: input.type,
      status: 'PENDING',
      otpHash: input.otpHash ?? null,
      requestedNonce: input.requestedNonce ?? null,
      requestedAt: input.requestedNonce ? new Date() : undefined,
      expiresAt: input.expiresAt ?? undefined,
      // Brute-force budget is cumulative: a re-request does NOT reset it.
      // Only an explicit reset (e.g. ops retry) clears it.
      attempts: input.resetAttempts ? 0 : undefined,
      verifiedAt: null,
    },
  });
  return toProof(row);
}

export async function getPickupHandover(orderId: string) {
  return prisma.pickupHandover.findUnique({ where: { orderId } });
}

export async function createPickupHandover(input: {
  orderId: string;
  issuedBy: string;
  codeHash: string;
  expiresAt: Date;
}): Promise<{ id: string; orderId: string; expiresAt: Date }> {
  // One ACTIVE handover at a time: drop any unredeemed prior code first.
  await prisma.pickupHandover.deleteMany({
    where: { orderId: input.orderId, redeemedAt: null },
  });
  const row = await prisma.pickupHandover.create({
    data: {
      orderId: input.orderId,
      code: input.codeHash,
      issuedBy: input.issuedBy,
      expiresAt: input.expiresAt,
    },
  });
  return { id: row.id, orderId: row.orderId, expiresAt: row.expiresAt };
}

export async function redeemPickupHandover(input: {
  orderId: string;
  code: string;
  riderId: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const now = new Date();
  const redeemed = await prisma.pickupHandover.updateMany({
    where: {
      orderId: input.orderId,
      code: hashHandoverCode(input.orderId, input.code),
      riderId: null,
      redeemedAt: null,
      expiresAt: { gt: now },
    },
    data: { riderId: input.riderId, redeemedAt: now },
  });
  if (redeemed.count === 0) {
    const any = await prisma.pickupHandover.findUnique({ where: { orderId: input.orderId } });
    if (!any) return { ok: false, reason: 'MISSING' };
    if (any.redeemedAt) return { ok: false, reason: 'USED' };
    if (any.expiresAt <= now) return { ok: false, reason: 'EXPIRED' };
    return { ok: false, reason: 'INVALID' };
  }
  return { ok: true };
}

export async function incrementProofAttempts(orderId: string): Promise<number> {
  const row = await prisma.deliveryProof.update({
    where: { orderId },
    data: { attempts: { increment: 1 } },
  });
  return row.attempts;
}

export async function verifyDeliveryProof(orderId: string, photoUrl?: string): Promise<DeliveryProofRow> {
  const row = await prisma.deliveryProof.update({
    where: { orderId },
    data: {
      status: 'VERIFIED',
      verifiedAt: new Date(),
      ...(photoUrl !== undefined ? { photoUrl } : {}),
    },
  });
  return toProof(row);
}

export async function failDeliveryProof(orderId: string): Promise<DeliveryProofRow> {
  const row = await prisma.deliveryProof.update({
    where: { orderId },
    data: { status: 'FAILED' },
  });
  return toProof(row);
}

/* ── COD collection (Phase 4) ─────────────────────────────────────────── */

export async function updateCod(
  orderId: string,
  patch: { collectedPaisa?: number; status?: string },
  /** Optimistic-concurrency guard: when set, the update only lands if the
   *  stored `codCollectedPaisa` still equals this value (concurrent-collect
   *  protection). Returns null on a lost race instead of overwriting. */
  expectedCollectedPaisa?: number,
): Promise<Order | null> {
  if (expectedCollectedPaisa !== undefined) {
    const res = await prisma.order.updateMany({
      where: { id: orderId, codCollectedPaisa: expectedCollectedPaisa },
      data: {
        ...(patch.collectedPaisa !== undefined ? { codCollectedPaisa: patch.collectedPaisa } : {}),
        ...(patch.status !== undefined ? { codStatus: patch.status } : {}),
      },
    });
    if ((res.count ?? 0) === 0) return null;
    const row = await prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
    return row ? toOrder(row) : null;
  }
  const row = await prisma.order.update({
    where: { id: orderId },
    data: {
      ...(patch.collectedPaisa !== undefined ? { codCollectedPaisa: patch.collectedPaisa } : {}),
      ...(patch.status !== undefined ? { codStatus: patch.status } : {}),
    },
    include: ORDER_INCLUDE,
  });
  return row ? toOrder(row) : null;
}

export interface CodCollectionInput {
  orderId: string;
  amountPaisa: number;
  method?: 'CASH' | 'UPI';
  idempotencyKey: string;
  actorId: string;
}

export interface CodCollectionOutcome {
  order: Order;
  replayed: boolean;
}

export interface CodCollectionAttempt {
  orderId: string;
  amountPaisa: number;
  method: 'CASH' | 'UPI' | null;
  createdAt: Date;
}

/** Exact lookup for recovering a timed-out rider collection after an app restart. */
export async function findCodCollectionAttempt(
  orderId: string,
  idempotencyKey: string,
): Promise<CodCollectionAttempt | null> {
  const row = await prisma.codCollection.findUnique({
    where: { orderId_idempotencyKey: { orderId, idempotencyKey } },
    select: { orderId: true, amountPaisa: true, method: true, createdAt: true },
  });
  if (!row) return null;
  // Prisma models this legacy-compatible nullable column as string|null;
  // narrow to the only values allowed by the DB CHECK constraint.
  const method = row.method === 'CASH' || row.method === 'UPI' ? row.method : null;
  return {
    orderId: row.orderId,
    amountPaisa: row.amountPaisa,
    method,
    createdAt: row.createdAt,
  };
}

/**
 * Record cash in one transaction: the (orderId, key) row is the idempotency
 * gate, the order update is version-CAS'd. A replay returns the committed
 * order untouched; a same-key retry after a crash therefore cannot add the
 * amount a second time.
 *
 * Order of operations matters: insert the key row FIRST. Concurrent same-key
 * requests then serialise on the unique index — the loser gets P2002 and
 * replays the winner instead of racing the CAS.
 */
export async function recordCodCollection(input: CodCollectionInput): Promise<CodCollectionOutcome> {
  const key = { orderId: input.orderId, idempotencyKey: input.idempotencyKey };
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.codCollection.findUnique({ where: { orderId_idempotencyKey: key } });
      if (existing) {
        // Older rows have method=null because the tender was not captured.
        // Preserve those replays as unknown; do not invent CASH/UPI history.
        if (
          existing.amountPaisa !== input.amountPaisa ||
          (existing.method != null && existing.method !== input.method)
        ) {
          throw conflict('Idempotency-Key reused with a different amount or tender method', {
            code: 'IDEMPOTENCY_CONFLICT',
            idempotencyKey: input.idempotencyKey,
          });
        }
        const replayedOrder = await tx.order.findUnique({ where: { id: input.orderId }, include: ORDER_INCLUDE });
        if (!replayedOrder) throw notFound('Order');
        return { order: toOrder(replayedOrder), replayed: true };
      }

      if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) {
        throw badRequest('amountPaisa must be a positive integer');
      }

      await tx.codCollection.create({
        data: {
          ...key,
          amountPaisa: input.amountPaisa,
          method: input.method,
          actorId: input.actorId,
        },
      });

      const current = await tx.order.findUnique({ where: { id: input.orderId }, include: ORDER_INCLUDE });
      if (!current) throw notFound('Order');
      if ((current.paymentMethod ?? 'PREPAID') !== 'COD') {
        throw conflict('Order is not cash on delivery', { code: 'NOT_COD' });
      }
      const terminal = new Set(['CANCELLED', 'REJECTED', 'RETURNED', 'REFUNDED']);
      if (terminal.has(current.status)) {
        throw conflict(`Cannot collect COD on a ${current.status} order`, {
          code: 'COD_ORDER_TERMINAL',
          status: current.status,
        });
      }
      if (current.codStatus === 'PAID') {
        throw conflict('COD already fully collected', { code: 'COD_ALREADY_PAID' });
      }
      if (current.codStatus === 'FAILED') {
        throw conflict('COD was marked failed — reconcile before collecting', {
          code: 'COD_FAILED',
          status: current.codStatus,
        });
      }

      const duePaisa = current.codDuePaisa ?? 0;
      const collectedPaisa = current.codCollectedPaisa ?? 0;
      const nextCollected = collectedPaisa + input.amountPaisa;
      if (nextCollected > duePaisa) {
        throw badRequest('Collected exceeds amount due', {
          code: 'COD_OVERPAY',
          duePaisa,
          collectedPaisa: nextCollected,
        });
      }
      const status: string = nextCollected >= duePaisa ? 'PAID' : 'PARTIAL';

      const cas = await tx.order.updateMany({
        where: { id: input.orderId, version: current.version ?? 0, codCollectedPaisa: collectedPaisa },
        data: {
          codCollectedPaisa: nextCollected,
          codStatus: status,
          version: { increment: 1 },
        },
      });
      if (cas.count === 0) {
        throw conflict('COD collection raced — retry', { code: 'COD_COLLECT_RACE' });
      }

      const updated = await tx.order.findUnique({
        where: { id: input.orderId },
        include: ORDER_INCLUDE,
      });
      if (!updated) throw notFound('Order');
      return { order: toOrder(updated), replayed: false };
    });
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') {
      const winner = await prisma.codCollection.findUnique({ where: { orderId_idempotencyKey: key } });
      if (winner) {
        if (
          winner.amountPaisa !== input.amountPaisa ||
          (winner.method != null && winner.method !== input.method)
        ) {
          throw conflict('Idempotency-Key reused with a different amount or tender method', {
            code: 'IDEMPOTENCY_CONFLICT',
            idempotencyKey: input.idempotencyKey,
          });
        }
        const row = await prisma.order.findUnique({ where: { id: input.orderId }, include: ORDER_INCLUDE });
        if (row) return { order: toOrder(row), replayed: true };
      }
    }
    throw err;
  }
}

/**
 * Mark COD failed, refusing to overwrite a fully paid or already-failed
 * collection. Returns null when the guard loses (caller reconciles).
 */
export async function markCodFailed(orderId: string): Promise<Order | null> {
  const cas = await prisma.order.updateMany({
    where: { id: orderId, codStatus: { notIn: ['PAID', 'FAILED'] } },
    data: { codStatus: 'FAILED', version: { increment: 1 } },
  });
  if ((cas.count ?? 0) === 0) return null;
  const row = await prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
  return row ? toOrder(row) : null;
}

// ---------------------------------------------------------------------------
// Durable order-creation idempotency (P0). Redis is no longer the authority;
// the (buyerId, key) unique index survives cache loss.
// ---------------------------------------------------------------------------

export interface OrderCreationIdempotencyRecord {
  id: string;
  buyerId: string;
  key: string;
  payloadHash: string;
  orderId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export async function findOrderCreationIdempotency(
  buyerId: string,
  key: string,
): Promise<OrderCreationIdempotencyRecord | null> {
  const row = await prisma.orderCreationIdempotency.findUnique({
    where: { buyerId_key: { buyerId, key } },
  });
  if (!row) return null;
  return {
    id: row.id,
    buyerId: row.buyerId,
    key: row.key,
    payloadHash: row.payloadHash,
    orderId: row.orderId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Try to claim (buyerId, key). Returns { claimed, record }. On a unique
 * violation (P2002) the existing row is fetched and returned with claimed=false.
 */
export async function claimOrderCreationIdempotency(
  buyerId: string,
  key: string,
  payloadHash: string,
): Promise<{ claimed: boolean; record: OrderCreationIdempotencyRecord }> {
  try {
    const row = await prisma.orderCreationIdempotency.create({
      data: { buyerId, key, payloadHash, orderId: null },
    });
    return {
      claimed: true,
      record: {
        id: row.id,
        buyerId: row.buyerId,
        key: row.key,
        payloadHash: row.payloadHash,
        orderId: row.orderId,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
    };
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002') {
      const existing = await findOrderCreationIdempotency(buyerId, key);
      if (existing) return { claimed: false, record: existing };
    }
    throw err;
  }
}

export async function commitOrderCreationIdempotency(
  buyerId: string,
  key: string,
  orderId: string,
): Promise<void> {
  await prisma.orderCreationIdempotency.updateMany({
    where: { buyerId, key },
    data: { orderId },
  });
}

export async function releaseOrderCreationIdempotency(
  buyerId: string,
  key: string,
  claimId: string,
): Promise<void> {
  // A reclaimed owner may encounter an expired quote or pricing failure
  // after the previous owner committed stock. Do not erase that intent.
  // Acquire the same claim lock as reserveCheckoutLines before reading the
  // journal, so release cannot race a new reservation on the current owner.
  const baseKey = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({ buyerId, key })).digest('hex');
  await prisma.$transaction(async (tx) => {
    const where = { buyerId, key, id: claimId, orderId: null };
    const owned = await tx.orderCreationIdempotency.updateMany({
      where,
      data: { updatedAt: new Date() },
    });
    if (owned.count !== 1) return;
    const effect = await tx.stockOperation.findFirst({
      where: { operationKey: { in: [baseKey, baseKey + ':promote', baseKey + ':reserve'] } },
      select: { id: true },
    });
    // Even an invalid/incomplete journal is evidence requiring investigation.
    if (effect) return;
    await tx.orderCreationIdempotency.deleteMany({ where });
  });
}

export async function reclaimStaleOrderCreationIdempotency(
  buyerId: string,
  key: string,
  olderThanMs: number,
  payloadHash: string,
): Promise<string | null> {
  const cutoff = new Date(Date.now() - olderThanMs);
  // Rotate ownership in place: the unique buyer/key and immutable intent
  // remain present throughout takeover. No delete/create admission gap.
  const generation = randomBytes(16).toString('hex');
  const res = await prisma.orderCreationIdempotency.updateMany({
    where: { buyerId, key, payloadHash, orderId: null, createdAt: { lt: cutoff } },
    data: { id: generation, createdAt: new Date() },
  });
  return res.count === 1 ? generation : null;
}


/**
 * Stock-affecting transitions are committed before their inventory side effect.
 * Return the small subset needed to retry those idempotent side effects after a
 * process crash or a transient inventory failure.
 */
export async function findStockAffectingOrderEvents(
  orderId: string,
): Promise<{ fromStatus: string; toStatus: string }[]> {
  return prisma.orderEvent.findMany({
    where: {
      orderId,
      toStatus: { in: ['CANCELLED', 'DELIVERED', 'RETURNED'] },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { fromStatus: true, toStatus: true },
  });
}

/** The selected line IDs are persisted before return inspection completes. */
export async function findReturnRequestOrderItemIds(orderId: string): Promise<string[]> {
  const row = await prisma.returnRequest.findUnique({
    where: { orderId },
    select: { orderItemIds: true },
  });
  return Array.isArray(row?.orderItemIds) ? row.orderItemIds : [];
}
