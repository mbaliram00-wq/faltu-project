import { prisma } from '@faltu/db';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import type { DispatchAssignment, QueueOrder } from './types.js';
import {
  haversineKm,
  pickBestRider,
  readRiderLocation,
  readRiderLocations,
  saveRiderLocation,
  type LatLng,
  type LocationKv,
  type RiderLocation,
} from './location.js';
import {
  findNearbyRiders,
  geoIndexUpsert,
  type GeoBucketKv,
} from './geo-index.js';

export type { LatLng, LocationKv, RiderLocation };

/** Orders still on a rider (count toward load). */
const ACTIVE_ORDER_STATUSES = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'] as const;

const FALLBACK_RIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** Demo store ~ Gurgaon Sector 29 (Stage 2 lite anchor). */
/** Auto-assign candidate radius — city-scale, beats old full-pool scan. */
export const GEO_NEAR_RADIUS_KM = 25;

export const DEFAULT_STORE_ANCHOR: LatLng = { lat: 28.4595, lng: 77.0266 };

function mapAssignment(row: {
  id: string;
  orderId: string;
  riderId: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}): DispatchAssignment {
  return {
    id: row.id,
    orderId: row.orderId,
    riderId: row.riderId,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Injected at composition root — advances order PACKED → ASSIGNED without order package import. */
export type TransitionOrder = (
  orderId: string,
  status: string,
  actorId: string,
) => Promise<{ id: string; status: string } | null>;

export type DispatchServiceDeps = {
  transitionOrder?: TransitionOrder;
  /** Default rider when body omits riderId and pool is empty (demo seed). */
  defaultRiderId?: string;
  /**
   * Rider pool for least-load auto-assign when riderId is omitted.
   * Stage 2 lite — balances active jobs (+ distance when locations known).
   */
  riderPool?: string[];
  /** Optional Redis (or other) KV for rider GPS; in-memory fallback. */
  locationKv?: LocationKv;
  /** Phase 2: geohash-bucket index for sub-100ms neighbor ranking. */
  geoIndexKv?: GeoBucketKv;
  /** Store lat/lng for distance-aware auto-assign (defaults to demo Gurgaon). */
  storeAnchor?: LatLng;
  /** Geo index coverage for auto-assign candidate ranking (km). */
  geoNearRadiusKm?: number;
  /** Stage 5 lite — feature flag gate (missing = allow). */
  isFeatureEnabled?: (key: string) => Promise<boolean>;
};

/**
 * Pure least-load pick. On ties, prefers earlier pool entry (stable / FIFO bias).
 */
export function pickLeastLoaded(
  pool: string[],
  loadByRider: Record<string, number>,
): string {
  if (pool.length === 0) throw new Error('rider pool empty');
  let best = pool[0]!;
  let bestLoad = loadByRider[best] ?? 0;
  for (let i = 1; i < pool.length; i++) {
    const id = pool[i]!;
    const n = loadByRider[id] ?? 0;
    if (n < bestLoad) {
      best = id;
      bestLoad = n;
    }
  }
  return best;
}

export async function listQueue(
  storeId: string | null,
  opts: {
    limit?: number;
    status?: string;
    offset?: number;
    /** Stage 147/237: createdAt or totalPaisa sort (default created_asc = FIFO). */
    sort?:
      | 'created_asc'
      | 'created_desc'
      | 'total_asc'
      | 'total_desc'
      | 'buyerId_asc'
      | 'buyerId_desc'
      | 'storeId_asc'
      | 'storeId_desc'
      | 'status_asc'
      | 'status_desc';
    /** Stage 177 */
    minTotalPaisa?: number;
    /** Stage 197 */
    maxTotalPaisa?: number;
    /** Stage 217: storeId startsWith (when storeId scope null) */
    storeIdPrefix?: string;
    /** Stage 248: status endsWith among queue statuses (ignored when status set). */
    statusSuffix?: string;
    /** Stage 257 */
    storeIdSuffix?: string;
    /** Stage 268 */
    statusPrefix?: string;
    /** Stage 277 */
    excludeStatus?: string;
    /** Stage 287 */
    buyerIdPrefix?: string;
    /** Stage 297 */
    buyerIdSuffix?: string;
    /** Stage 307 */
    excludeStatusPrefix?: string;
    /** Stage 317 */
    excludeStatusSuffix?: string;
    /** Stage 337 */
    excludeBuyerIdPrefix?: string;
    /** Stage 347 */
    excludeBuyerIdSuffix?: string;
    /** Stage 357 */
    excludeStoreIdPrefix?: string;
    /** Stage 367 */
    excludeStoreIdSuffix?: string;
    /** Stage 377 */
    excludeStoreIdContains?: string;
    /** Stage 522 */
    excludeStoreId?: string;
    /** Stage 387 */
    excludeBuyerIdContains?: string;
    /** Stage 503 */
    excludeBuyerId?: string;
    /** Stage 427 */
    excludeStatusContains?: string;
    /** Stage 437 */
    buyerIdContains?: string;
    /** Stage 447 */
    storeIdContains?: string;
    /** Stage 457 */
    statusContains?: string;
  } = {},
): Promise<QueueOrder[]> {
  // Stage 80: optional limit (1–200, default 100)
  const n = opts.limit === undefined ? 100 : Math.floor(Number(opts.limit));
  const take = Number.isFinite(n) ? Math.min(200, Math.max(1, n)) : 100;
  // Stage 110: optional offset
  const off = opts.offset === undefined ? 0 : Math.floor(Number(opts.offset));
  const skip = Number.isFinite(off) && off > 0 ? Math.min(10_000, off) : 0;
  // Stage 84/248: optional status / statusSuffix filter (PACKED | ASSIGNED)
  let statuses: string[] =
    opts.status === 'PACKED' || opts.status === 'ASSIGNED'
      ? [opts.status]
      : ['PACKED', 'ASSIGNED'];
  if (!opts.status && opts.statusPrefix) {
    const pref = opts.statusPrefix.trim();
    if (pref) {
      statuses = statuses.filter((s) => s.startsWith(pref));
    }
  }
  if (!opts.status && !opts.statusPrefix && opts.statusSuffix) {
    const suf = opts.statusSuffix.trim();
    if (suf) {
      statuses = statuses.filter((s) => s.endsWith(suf));
    }
  }
  // Stage 277
  if (opts.excludeStatus) {
    statuses = statuses.filter((s) => s !== opts.excludeStatus);
  }
  // Stage 307
  if (!opts.excludeStatus && opts.excludeStatusPrefix) {
    const pref = opts.excludeStatusPrefix.trim();
    if (pref) statuses = statuses.filter((s) => !s.startsWith(pref));
  }
  // Stage 317
  if (!opts.excludeStatus && !opts.excludeStatusPrefix && opts.excludeStatusSuffix) {
    const suf = opts.excludeStatusSuffix.trim();
    if (suf) statuses = statuses.filter((s) => !s.endsWith(suf));
  }
  // Stage 427
  if (
    !opts.excludeStatus &&
    !opts.excludeStatusPrefix &&
    !opts.excludeStatusSuffix &&
    opts.excludeStatusContains
  ) {
    const sub = opts.excludeStatusContains.trim();
    if (sub) statuses = statuses.filter((s) => !s.includes(sub));
  }
  // Stage 457
  if (
    !opts.status &&
    !opts.statusPrefix &&
    !opts.statusSuffix &&
    !opts.excludeStatus &&
    !opts.excludeStatusPrefix &&
    !opts.excludeStatusSuffix &&
    !opts.excludeStatusContains &&
    opts.statusContains
  ) {
    const sub = opts.statusContains.trim();
    if (sub) statuses = statuses.filter((s) => s.includes(sub));
  }
  if (statuses.length === 0) return [];
  // Stage 147/237
  const orderBy =
    opts.sort === 'created_desc'
      ? { createdAt: 'desc' as const }
      : opts.sort === 'total_asc'
        ? { totalPaisa: 'asc' as const }
        : opts.sort === 'total_desc'
          ? { totalPaisa: 'desc' as const }
          : opts.sort === 'buyerId_asc'
            ? { buyerId: 'asc' as const }
            : opts.sort === 'buyerId_desc'
              ? { buyerId: 'desc' as const }
              : opts.sort === 'storeId_asc'
                ? { storeId: 'asc' as const }
                : opts.sort === 'storeId_desc'
                  ? { storeId: 'desc' as const }
                  : opts.sort === 'status_asc'
                    ? { status: 'asc' as const }
                    : opts.sort === 'status_desc'
                      ? { status: 'desc' as const }
                      : { createdAt: 'asc' as const };
  const minTotal =
    opts.minTotalPaisa !== undefined && Number.isFinite(Number(opts.minTotalPaisa))
      ? Math.floor(Number(opts.minTotalPaisa))
      : undefined;
  const maxTotal =
    opts.maxTotalPaisa !== undefined && Number.isFinite(Number(opts.maxTotalPaisa))
      ? Math.floor(Number(opts.maxTotalPaisa))
      : undefined;
  const totalWhere: { gte?: number; lte?: number } = {};
  if (minTotal !== undefined && minTotal >= 0) totalWhere.gte = minTotal;
  if (maxTotal !== undefined && maxTotal >= 0) totalWhere.lte = maxTotal;
  const orders = await prisma.order.findMany({
    where: {
      status: { in: [...statuses] },
      ...(storeId
        ? { storeId }
        : opts.storeIdPrefix
          ? { storeId: { startsWith: opts.storeIdPrefix } }
          : opts.storeIdSuffix
            ? { storeId: { endsWith: opts.storeIdSuffix } }
            : opts.excludeStoreId
              ? { storeId: { not: opts.excludeStoreId } }
            : opts.excludeStoreIdPrefix
              ? { NOT: { storeId: { startsWith: opts.excludeStoreIdPrefix } } }
              : opts.excludeStoreIdSuffix
                ? { NOT: { storeId: { endsWith: opts.excludeStoreIdSuffix } } }
                : opts.excludeStoreIdContains
                  ? { NOT: { storeId: { contains: opts.excludeStoreIdContains } } }
                  : opts.storeIdContains
                    ? { storeId: { contains: opts.storeIdContains } }
                    : {}),
      ...(opts.buyerIdPrefix
        ? { buyerId: { startsWith: opts.buyerIdPrefix } }
        : opts.buyerIdSuffix
          ? { buyerId: { endsWith: opts.buyerIdSuffix } }
          : opts.excludeBuyerId
            ? { buyerId: { not: opts.excludeBuyerId } }
          : opts.excludeBuyerIdPrefix
            ? { NOT: { buyerId: { startsWith: opts.excludeBuyerIdPrefix } } }
            : opts.excludeBuyerIdSuffix
              ? { NOT: { buyerId: { endsWith: opts.excludeBuyerIdSuffix } } }
              : opts.excludeBuyerIdContains
                ? { NOT: { buyerId: { contains: opts.excludeBuyerIdContains } } }
                : opts.buyerIdContains
                  ? { buyerId: { contains: opts.buyerIdContains } }
                  : {}),
      ...(totalWhere.gte !== undefined || totalWhere.lte !== undefined
        ? { totalPaisa: totalWhere }
        : {}),
    },
    include: { dispatch: true },
    orderBy,
    take,
    skip,
  });
  return orders.map((o) => ({
    id: o.id,
    storeId: o.storeId,
    status: o.status,
    totalPaisa: o.totalPaisa,
    buyerId: o.buyerId,
    assignment: o.dispatch ? mapAssignment(o.dispatch) : null,
  }));
}

export async function getAssignment(orderId: string): Promise<DispatchAssignment | null> {
  const row = await prisma.dispatchAssignment.findUnique({ where: { orderId } });
  return row ? mapAssignment(row) : null;
}

/**
 * Active jobs for a rider (ASSIGNED | PICKED_UP | IN_TRANSIT).
 * Stage 2 lite — no geo; used by rider apps instead of filtering the full queue.
 */
export async function listMyAssignments(
  riderId: string,
  opts: {
    limit?: number;
    status?: string;
    offset?: number;
    /** Stage 161 */
    sort?: 'created_asc' | 'created_desc' | 'storeId_asc' | 'storeId_desc';
    /** Stage 198 */
    storeId?: string;
    /** Stage 218 */
    minTotalPaisa?: number;
    /** Stage 228 */
    maxTotalPaisa?: number;
    /** Stage 247: status startsWith among active set (ignored when status exact set). */
    statusPrefix?: string;
    /** Stage 267 */
    storeIdPrefix?: string;
    /** Stage 286 */
    storeIdSuffix?: string;
    /** Stage 306: status endsWith among active set */
    statusSuffix?: string;
    /** Stage 326 */
    excludeStatus?: string;
    /** Stage 346 */
    excludeStatusPrefix?: string;
    /** Stage 366 */
    excludeStoreIdPrefix?: string;
    /** Stage 386 */
    excludeStoreIdSuffix?: string;
    /** Stage 406 */
    excludeStoreIdContains?: string;
    /** Stage 446 */
    storeIdContains?: string;
    /** Stage 479 */
    statusContains?: string;
    /** Stage 480 */
    excludeStatusContains?: string;
    /** Stage 493 */
    excludeStatusSuffix?: string;
    /** Stage 502 */
    excludeStoreId?: string;
    /** Stage 523 */
    excludeBuyerId?: string;
    /** Stage 524 */
    buyerIdContains?: string;
    /** Stage 525 */
    buyerIdPrefix?: string;
    /** Stage 526 */
    buyerIdSuffix?: string;
  } = {},
): Promise<QueueOrder[]> {
  // Stage 81: optional limit (1–100, default 50)
  const n = opts.limit === undefined ? 50 : Math.floor(Number(opts.limit));
  const take = Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : 50;
  // Stage 127: optional offset
  const off = opts.offset === undefined ? 0 : Math.floor(Number(opts.offset));
  const skip = Number.isFinite(off) && off > 0 ? Math.min(10_000, off) : 0;
  // Stage 99/247: optional status / statusPrefix among active set
  let statusFilter: string[] = [...ACTIVE_ORDER_STATUSES];
  if (opts.status && (ACTIVE_ORDER_STATUSES as readonly string[]).includes(opts.status)) {
    statusFilter = [opts.status];
  } else if (opts.statusPrefix) {
    const pref = opts.statusPrefix.trim();
    if (pref) {
      statusFilter = statusFilter.filter((s) => s.startsWith(pref));
    }
  } else if (opts.statusSuffix) {
    const suf = opts.statusSuffix.trim();
    if (suf) {
      statusFilter = statusFilter.filter((s) => s.endsWith(suf));
    }
  } else if (opts.statusContains) {
    // Stage 479
    const sub = opts.statusContains.trim();
    if (sub) statusFilter = statusFilter.filter((s) => s.includes(sub));
  }
  // Stage 326
  if (opts.excludeStatus) {
    statusFilter = statusFilter.filter((s) => s !== opts.excludeStatus);
  }
  // Stage 346
  if (!opts.excludeStatus && opts.excludeStatusPrefix) {
    const pref = opts.excludeStatusPrefix.trim();
    if (pref) statusFilter = statusFilter.filter((s) => !s.startsWith(pref));
  }
  // Stage 480
  if (!opts.excludeStatus && opts.excludeStatusContains) {
    const sub = opts.excludeStatusContains.trim();
    if (sub) statusFilter = statusFilter.filter((s) => !s.includes(sub));
  }
  // Stage 493
  if (!opts.excludeStatus && opts.excludeStatusSuffix) {
    const suf = opts.excludeStatusSuffix.trim();
    if (suf) statusFilter = statusFilter.filter((s) => !s.endsWith(suf));
  }
  if (statusFilter.length === 0) return [];
  // Stage 161/426
  const orderBy =
    opts.sort === 'created_desc'
      ? { createdAt: 'desc' as const }
      : opts.sort === 'storeId_asc'
        ? { order: { storeId: 'asc' as const } }
        : opts.sort === 'storeId_desc'
          ? { order: { storeId: 'desc' as const } }
          : { createdAt: 'asc' as const };
  const rows = await prisma.dispatchAssignment.findMany({
    where: {
      riderId,
      order: {
        status: { in: statusFilter },
        ...(opts.storeId
          ? { storeId: opts.storeId }
          : opts.excludeStoreId
            ? { storeId: { not: opts.excludeStoreId } }
          : opts.storeIdPrefix
            ? { storeId: { startsWith: opts.storeIdPrefix } }
            : opts.storeIdSuffix
              ? { storeId: { endsWith: opts.storeIdSuffix } }
              : opts.excludeStoreIdPrefix
                ? { NOT: { storeId: { startsWith: opts.excludeStoreIdPrefix } } }
                : opts.excludeStoreIdSuffix
                  ? { NOT: { storeId: { endsWith: opts.excludeStoreIdSuffix } } }
                  : opts.excludeStoreIdContains
                    ? { NOT: { storeId: { contains: opts.excludeStoreIdContains } } }
                    : opts.storeIdContains
                      ? { storeId: { contains: opts.storeIdContains } }
                      : {}),
        ...(opts.excludeBuyerId
          ? { buyerId: { not: opts.excludeBuyerId } }
          : opts.buyerIdPrefix
            ? { buyerId: { startsWith: opts.buyerIdPrefix } }
            : opts.buyerIdSuffix
              ? { buyerId: { endsWith: opts.buyerIdSuffix } }
              : opts.buyerIdContains
                ? { buyerId: { contains: opts.buyerIdContains } }
                : {}),
        ...(() => {
          const tw: { gte?: number; lte?: number } = {};
          if (
            opts.minTotalPaisa !== undefined &&
            Number.isFinite(Number(opts.minTotalPaisa)) &&
            Math.floor(Number(opts.minTotalPaisa)) >= 0
          ) {
            tw.gte = Math.floor(Number(opts.minTotalPaisa));
          }
          if (
            opts.maxTotalPaisa !== undefined &&
            Number.isFinite(Number(opts.maxTotalPaisa)) &&
            Math.floor(Number(opts.maxTotalPaisa)) >= 0
          ) {
            tw.lte = Math.floor(Number(opts.maxTotalPaisa));
          }
          return tw.gte !== undefined || tw.lte !== undefined
            ? { totalPaisa: tw }
            : {};
        })(),
      },
    },
    include: {
      order: {
        select: {
          id: true,
          storeId: true,
          status: true,
          totalPaisa: true,
          buyerId: true,
        },
      },
    },
    orderBy,
    take,
    skip,
  });
  return rows.map((r) => ({
    id: r.order.id,
    storeId: r.order.storeId,
    status: r.order.status,
    totalPaisa: r.order.totalPaisa,
    buyerId: r.order.buyerId,
    assignment: mapAssignment(r),
  }));
}

/**
 * Upsert DispatchAssignment and transition order to ASSIGNED when still PACKED.
 * Stage 1: no batching / scoring — partner picks rider (or seed default).
 */
export async function assignOrder(
  orderId: string,
  riderId: string | undefined,
  actorId: string,
  deps: DispatchServiceDeps = {},
): Promise<DispatchAssignment> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { dispatch: true },
  });
  if (!order) throw notFound('Order');
  if (order.status !== 'PACKED' && order.status !== 'ASSIGNED') {
    throw conflict(`Order must be PACKED or ASSIGNED to dispatch (got ${order.status})`, {
      code: 'INVALID_DISPATCH_STATUS',
      status: order.status,
    });
  }

  const resolvedRider = riderId ?? deps.defaultRiderId ?? FALLBACK_RIDER;
  if (!resolvedRider) throw badRequest('riderId required');

  const row = await prisma.dispatchAssignment.upsert({
    where: { orderId },
    create: {
      orderId,
      riderId: resolvedRider,
      status: 'ASSIGNED',
    },
    update: {
      riderId: resolvedRider,
      status: 'ASSIGNED',
    },
  });

  if (order.status === 'PACKED' && deps.transitionOrder) {
    const updated = await deps.transitionOrder(orderId, 'ASSIGNED', actorId);
    if (!updated) {
      throw conflict('Assignment saved but order transition to ASSIGNED failed', {
        code: 'ORDER_TRANSITION_FAILED',
        orderId,
      });
    }
  }

  return mapAssignment(row);
}

async function loadCounts(pool: string[]): Promise<Record<string, number>> {
  const loads: Record<string, number> = {};
  for (const id of pool) loads[id] = 0;
  if (pool.length === 0) return loads;

  const rows = await prisma.dispatchAssignment.findMany({
    where: {
      riderId: { in: pool },
      order: { status: { in: [...ACTIVE_ORDER_STATUSES] } },
    },
    select: { riderId: true },
  });
  for (const r of rows) {
    if (r.riderId && loads[r.riderId] !== undefined) {
      loads[r.riderId] = (loads[r.riderId] ?? 0) + 1;
    }
  }
  return loads;
}

function resolvePool(deps: DispatchServiceDeps, forcedRiderId?: string): string[] {
  if (forcedRiderId) return [forcedRiderId];
  if (deps.riderPool && deps.riderPool.length > 0) return [...deps.riderPool];
  if (deps.defaultRiderId) return [deps.defaultRiderId];
  return [FALLBACK_RIDER];
}

/**
 * Stage 2 lite: assign every PACKED order in queue.
 * - Explicit riderId → all to that rider.
 * - Else pickBestRider: load*10 + distanceKm (when locations known), FIFO pool ties.
 * Falls back to least-load only if no locations / no anchor effect.
 */
export async function autoAssignPacked(
  storeId: string | null,
  actorId: string,
  deps: DispatchServiceDeps = {},
  riderId?: string,
): Promise<DispatchAssignment[]> {
  if (deps.isFeatureEnabled && !(await deps.isFeatureEnabled('auto_dispatch'))) {
    throw conflict('Feature disabled: auto_dispatch', {
      code: 'FEATURE_DISABLED',
      flag: 'auto_dispatch',
    });
  }
  const queue = await listQueue(storeId);
  const packed = queue.filter((o) => o.status === 'PACKED');
  const pool = resolvePool(deps, riderId);
  const loads = await loadCounts(pool);
  const anchor = deps.storeAnchor ?? DEFAULT_STORE_ANCHOR;
  let locById = new Map<string, RiderLocation>();
  if (!riderId) {
    if (deps.geoIndexKv) {
      const near = await findNearbyRiders(
        anchor,
        deps.geoNearRadiusKm ?? GEO_NEAR_RADIUS_KM,
        deps.geoIndexKv,
        pool.length * 2,
      );
      locById = new Map(near.map((l) => [l.riderId, l]));
      // fallback for pool members the index didn't cover (no GPS / beyond radius)
      for (const id of pool) {
        if (!locById.has(id)) {
          const loc = await readRiderLocation(id, deps.locationKv);
          if (loc) locById.set(id, loc);
        }
      }
    } else {
      const locs = await readRiderLocations(pool, deps.locationKv);
      locById = new Map(locs.map((l) => [l.riderId, l]));
    }
  }
  const distances: Record<string, number | null> = {};
  for (const id of pool) {
    const loc = locById.get(id);
    distances[id] = loc ? haversineKm(anchor, loc) : null;
  }
  const out: DispatchAssignment[] = [];

  for (const o of packed) {
    const chosen = pickBestRider(pool, loads, distances);
    out.push(await assignOrder(o.id, chosen, actorId, deps));
    loads[chosen] = (loads[chosen] ?? 0) + 1;
  }
  return out;
}

export async function updateRiderLocation(
  riderId: string,
  lat: number,
  lng: number,
  deps: DispatchServiceDeps = {},
  vehicleType?: string,
): Promise<RiderLocation> {
  const loc = await saveRiderLocation(riderId, lat, lng, deps.locationKv, vehicleType);
  if (deps.geoIndexKv) {
    try {
      await geoIndexUpsert(loc, deps.geoIndexKv);
    } catch {
      // index is best-effort — per-rider KV still authoritative
    }
  }
  return loc;
}

export async function getRiderLocation(
  riderId: string,
  deps: DispatchServiceDeps = {},
): Promise<RiderLocation | null> {
  return readRiderLocation(riderId, deps.locationKv);
}

/** Locations for pool riders (ops board). */
export async function listPoolLocations(
  deps: DispatchServiceDeps = {},
  opts: {
    limit?: number;
    withGps?: boolean;
    /** Stage 157 */
    offset?: number;
    /** Stage 178/219 */
    sort?: 'updated_asc' | 'updated_desc' | 'riderId_asc' | 'riderId_desc';
    /** Stage 199 */
    riderIdPrefix?: string;
    /** Stage 239: updatedAt ≥ ISO */
    updatedSince?: string;
    /** Stage 259: updatedAt ≤ ISO */
    updatedUntil?: string;
    /** Stage 279 */
    riderId?: string;
    /** Stage 299 */
    riderIdSuffix?: string;
    /** Stage 319 */
    excludeRiderId?: string;
    /** Stage 339 */
    excludeRiderIdSuffix?: string;
    /** Stage 359: only rows missing GPS */
    withoutGps?: boolean;
    /** Stage 379 */
    excludeRiderIdContains?: string;
    /** Stage 399 */
    riderIdContains?: string;
    /** Stage 419: require updatedAt */
    hasUpdatedAt?: boolean;
    /** Stage 439: missing updatedAt */
    withoutUpdatedAt?: boolean;
    /** Stage 459 */
    excludeRiderIdPrefix?: string;
  } = {},
): Promise<RiderLocation[]> {
  const pool = resolvePool(deps);
  let rows = await readRiderLocations(pool, deps.locationKv);
  // Stage 121: only riders with known lat/lng
  if (opts.withGps) {
    rows = rows.filter(
      (r) => typeof r.lat === 'number' && typeof r.lng === 'number' && Number.isFinite(r.lat),
    );
  }
  // Stage 359
  if (opts.withoutGps) {
    rows = rows.filter(
      (r) => !(typeof r.lat === 'number' && typeof r.lng === 'number' && Number.isFinite(r.lat)),
    );
  }
  // Stage 279 exact riderId
  if (opts.riderId) {
    rows = rows.filter((r) => r.riderId === opts.riderId);
  }
  // Stage 199
  if (!opts.riderId && opts.riderIdPrefix) {
    const pref = opts.riderIdPrefix.trim();
    if (pref) {
      rows = rows.filter((r) => r.riderId.startsWith(pref));
    }
  }
  // Stage 299
  if (!opts.riderId && !opts.riderIdPrefix && opts.riderIdSuffix) {
    const suf = opts.riderIdSuffix.trim();
    if (suf) {
      rows = rows.filter((r) => r.riderId.endsWith(suf));
    }
  }
  // Stage 319
  if (!opts.riderId && opts.excludeRiderId) {
    rows = rows.filter((r) => r.riderId !== opts.excludeRiderId);
  }
  // Stage 339
  if (!opts.riderId && !opts.excludeRiderId && opts.excludeRiderIdSuffix) {
    const suf = opts.excludeRiderIdSuffix.trim();
    if (suf) rows = rows.filter((r) => !r.riderId.endsWith(suf));
  }
  // Stage 379
  if (!opts.riderId && !opts.excludeRiderId && !opts.excludeRiderIdSuffix && opts.excludeRiderIdContains) {
    const sub = opts.excludeRiderIdContains.trim().toLowerCase();
    if (sub) rows = rows.filter((r) => !r.riderId.toLowerCase().includes(sub));
  }
  // Stage 399
  if (!opts.riderId && opts.riderIdContains) {
    const sub = opts.riderIdContains.trim().toLowerCase();
    if (sub) rows = rows.filter((r) => r.riderId.toLowerCase().includes(sub));
  }
  // Stage 419
  if (opts.hasUpdatedAt) {
    rows = rows.filter((r) => !!(r.updatedAt && String(r.updatedAt).trim()));
  }
  // Stage 439
  if (opts.withoutUpdatedAt) {
    rows = rows.filter((r) => !(r.updatedAt && String(r.updatedAt).trim()));
  }
  // Stage 459
  if (!opts.riderId && opts.excludeRiderIdPrefix) {
    const pref = opts.excludeRiderIdPrefix.trim();
    if (pref) rows = rows.filter((r) => !r.riderId.startsWith(pref));
  }
  // Stage 239/259
  if (opts.updatedSince) {
    const sinceMs = new Date(opts.updatedSince).getTime();
    if (!Number.isNaN(sinceMs)) {
      rows = rows.filter((r) => {
        const ms = new Date(r.updatedAt ?? 0).getTime();
        return !Number.isNaN(ms) && ms >= sinceMs;
      });
    }
  }
  if (opts.updatedUntil) {
    const untilMs = new Date(opts.updatedUntil).getTime();
    if (!Number.isNaN(untilMs)) {
      rows = rows.filter((r) => {
        const ms = new Date(r.updatedAt ?? 0).getTime();
        return !Number.isNaN(ms) && ms <= untilMs;
      });
    }
  }
  // Stage 178/219
  if (opts.sort === 'updated_asc' || opts.sort === 'updated_desc') {
    const dir = opts.sort === 'updated_asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      const ua = a.updatedAt ?? '';
      const ub = b.updatedAt ?? '';
      return ua < ub ? -dir : ua > ub ? dir : 0;
    });
  } else if (opts.sort === 'riderId_asc' || opts.sort === 'riderId_desc') {
    const dir = opts.sort === 'riderId_asc' ? 1 : -1;
    rows = [...rows].sort((a, b) =>
      a.riderId < b.riderId ? -dir : a.riderId > b.riderId ? dir : 0,
    );
  }
  // Stage 157
  if (opts.offset !== undefined) {
    const off = Math.floor(Number(opts.offset));
    if (Number.isFinite(off) && off > 0) {
      rows = rows.slice(Math.min(10_000, off));
    }
  }
  // Stage 91: optional limit
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      rows = rows.slice(0, Math.min(100, n));
    }
  }
  return rows;
}

export type RiderLoad = {
  riderId: string;
  active: number;
  /** Present when rider has pinged GPS. */
  lat?: number;
  lng?: number;
  /** km to storeAnchor when lat/lng known. */
  distanceKm?: number;
  locationUpdatedAt?: string;
  /** Phase 2: vehicle type for fleet telemetry. */
  vehicleType?: string;
};

/**
 * Active job counts for the configured rider pool (or default).
 * Includes last GPS + distance to store when known (Stage 2 lite).
 */
export async function listRiderLoads(
  deps: DispatchServiceDeps = {},
  opts: {
    limit?: number;
    minActive?: number;
    maxActive?: number;
    /** Stage 137: only riders with known GPS */
    withGps?: boolean;
    /** Stage 156/227/278 */
    sort?:
      | 'active_asc'
      | 'active_desc'
      | 'distance_asc'
      | 'distance_desc'
      | 'riderId_asc'
      | 'riderId_desc';
    /** Stage 166 */
    offset?: number;
    /** Stage 186: only riders with distanceKm ≤ (requires GPS) */
    maxDistanceKm?: number;
    /** Stage 207: distanceKm ≥ (requires GPS) */
    minDistanceKm?: number;
    /** Stage 238 */
    riderIdPrefix?: string;
    /** Stage 258 */
    riderIdSuffix?: string;
    /** Stage 298 */
    riderId?: string;
    /** Stage 318 */
    excludeRiderIdPrefix?: string;
    /** Stage 338 */
    excludeRiderIdSuffix?: string;
    /** Stage 358 */
    zeroActive?: boolean;
    /** Stage 378 */
    hasActive?: boolean;
    /** Stage 398: only riders with known distanceKm */
    withDistance?: boolean;
    /** Stage 418: missing distanceKm */
    withoutDistance?: boolean;
    /** Stage 438: distanceKm === 0 */
    zeroDistance?: boolean;
    /** Stage 458: active === exactActive */
    exactActive?: number;
    /** Stage 494 */
    excludeRiderId?: string;
    /** Stage 469: distanceKm === exactDistanceKm */
    exactDistanceKm?: number;
  } = {},
): Promise<RiderLoad[]> {
  const pool = resolvePool(deps);
  const loads = await loadCounts(pool);
  const anchor = deps.storeAnchor ?? DEFAULT_STORE_ANCHOR;
  const locs = await readRiderLocations(pool, deps.locationKv);
  const locById = new Map(locs.map((l) => [l.riderId, l]));
  let rows = pool.map((riderId) => {
    const loc = locById.get(riderId);
    const row: RiderLoad = {
      riderId,
      active: loads[riderId] ?? 0,
    };
    if (loc) {
      row.lat = loc.lat;
      row.lng = loc.lng;
      row.distanceKm = Math.round(haversineKm(anchor, loc) * 100) / 100;
      row.locationUpdatedAt = loc.updatedAt;
      row.vehicleType = loc.vehicleType;
    }
    return row;
  });
  // Stage 100: min active jobs
  if (opts.minActive !== undefined) {
    const min = Math.floor(Number(opts.minActive));
    if (Number.isFinite(min) && min >= 0) {
      rows = rows.filter((r) => r.active >= min);
    }
  }
  // Stage 118: max active jobs
  if (opts.maxActive !== undefined) {
    const max = Math.floor(Number(opts.maxActive));
    if (Number.isFinite(max) && max >= 0) {
      rows = rows.filter((r) => r.active <= max);
    }
  }
  // Stage 137: GPS known
  if (opts.withGps) {
    rows = rows.filter(
      (r) => typeof r.lat === 'number' && typeof r.lng === 'number' && Number.isFinite(r.lat),
    );
  }
  // Stage 298
  if (opts.riderId) {
    rows = rows.filter((r) => r.riderId === opts.riderId);
  }
  // Stage 238
  if (!opts.riderId && opts.riderIdPrefix) {
    const pref = opts.riderIdPrefix.trim();
    if (pref) {
      rows = rows.filter((r) => r.riderId.startsWith(pref));
    }
  }
  // Stage 258
  if (!opts.riderId && !opts.riderIdPrefix && opts.riderIdSuffix) {
    const suf = opts.riderIdSuffix.trim();
    if (suf) {
      rows = rows.filter((r) => r.riderId.endsWith(suf));
    }
  }
  // Stage 318
  if (!opts.riderId && opts.excludeRiderIdPrefix) {
    const pref = opts.excludeRiderIdPrefix.trim();
    if (pref) rows = rows.filter((r) => !r.riderId.startsWith(pref));
  }
  // Stage 338
  if (!opts.riderId && !opts.excludeRiderIdPrefix && opts.excludeRiderIdSuffix) {
    const suf = opts.excludeRiderIdSuffix.trim();
    if (suf) rows = rows.filter((r) => !r.riderId.endsWith(suf));
  }
  // Stage 358
  if (opts.zeroActive) {
    rows = rows.filter((r) => r.active === 0);
  }
  // Stage 378
  if (opts.hasActive) {
    rows = rows.filter((r) => r.active > 0);
  }
  // Stage 398
  if (opts.withDistance) {
    rows = rows.filter(
      (r) => typeof r.distanceKm === 'number' && Number.isFinite(r.distanceKm),
    );
  }
  // Stage 418
  if (opts.withoutDistance) {
    rows = rows.filter(
      (r) => !(typeof r.distanceKm === 'number' && Number.isFinite(r.distanceKm)),
    );
  }
  // Stage 438
  if (opts.zeroDistance) {
    rows = rows.filter(
      (r) => typeof r.distanceKm === 'number' && Number.isFinite(r.distanceKm) && r.distanceKm === 0,
    );
  }
  // Stage 494
  if (opts.excludeRiderId) {
    const ex = opts.excludeRiderId.trim();
    if (ex) rows = rows.filter((r) => r.riderId !== ex);
  }
  // Stage 458
  if (opts.exactActive !== undefined) {
    const n = Math.floor(Number(opts.exactActive));
    if (Number.isFinite(n) && n >= 0) {
      rows = rows.filter((r) => r.active === n);
    }
  }
  // Stage 469
  if (opts.exactDistanceKm !== undefined) {
    const n = Number(opts.exactDistanceKm);
    if (Number.isFinite(n) && n >= 0) {
      rows = rows.filter(
        (r) =>
          typeof r.distanceKm === 'number' &&
          Number.isFinite(r.distanceKm) &&
          r.distanceKm === n,
      );
    }
  }
  // Stage 186
  if (opts.maxDistanceKm !== undefined) {
    const max = Number(opts.maxDistanceKm);
    if (Number.isFinite(max) && max >= 0) {
      rows = rows.filter(
        (r) => typeof r.distanceKm === 'number' && Number.isFinite(r.distanceKm) && r.distanceKm <= max,
      );
    }
  }
  // Stage 207
  if (opts.minDistanceKm !== undefined) {
    const min = Number(opts.minDistanceKm);
    if (Number.isFinite(min) && min >= 0) {
      rows = rows.filter(
        (r) => typeof r.distanceKm === 'number' && Number.isFinite(r.distanceKm) && r.distanceKm >= min,
      );
    }
  }
  // Stage 156/227
  if (opts.sort === 'active_asc') {
    rows = [...rows].sort((a, b) => a.active - b.active);
  } else if (opts.sort === 'active_desc') {
    rows = [...rows].sort((a, b) => b.active - a.active);
  } else if (opts.sort === 'distance_asc' || opts.sort === 'distance_desc') {
    const dir = opts.sort === 'distance_asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      const da = typeof a.distanceKm === 'number' ? a.distanceKm : Number.POSITIVE_INFINITY;
      const db = typeof b.distanceKm === 'number' ? b.distanceKm : Number.POSITIVE_INFINITY;
      return da < db ? -dir : da > db ? dir : 0;
    });
  } else if (opts.sort === 'riderId_asc' || opts.sort === 'riderId_desc') {
    const dir = opts.sort === 'riderId_asc' ? 1 : -1;
    rows = [...rows].sort((a, b) =>
      a.riderId < b.riderId ? -dir : a.riderId > b.riderId ? dir : 0,
    );
  }
  // Stage 166 then 82: offset then limit
  if (opts.offset !== undefined) {
    const off = Math.floor(Number(opts.offset));
    if (Number.isFinite(off) && off > 0) {
      rows = rows.slice(Math.min(10_000, off));
    }
  }
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      rows = rows.slice(0, Math.min(100, n));
    }
  }
  return rows;
}
