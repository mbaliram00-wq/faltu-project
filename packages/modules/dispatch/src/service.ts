import { prisma } from '@faltu/db';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError, badRequest, conflict, notFound } from '@faltu/utils/error';
import { haversineKm } from '@faltu/utils/geo';
import { localHours } from '@faltu/utils/time';
import { randomUUID } from 'node:crypto';
import type { DispatchAssignment, DispatchOffer, QueueOrder } from './types.js';
import {
  MAX_RIDER_SPEED_KMH,
  pickBestRider,
  readRiderLocation,
  readRiderLocations,
  saveRiderLocation,
  type LatLng,
  type LocationExtra,
  type LocationKv,
  type RiderLocation,
} from './location.js';
import {
  findNearbyRiders,
  geoIndexUpsert,
  type GeoBucketKv,
} from './geo-index.js';
import {
  h3IndexUpsert,
  findNearestRidersH3 as findNearestRidersH3Impl,
  H3_DISPATCH_RESOLUTION,
} from './h3-index.js';
import { latLngToCell, cellToLatLng } from 'h3-js';
import {
  GOOD_MATCH_SCORE,
  MIN_DISPATCH_SCORE,
  kmToEtaMin,
  rankCandidates,
  type RiderFactorInput,
} from './matching.js';
import { computeSurgeMultiplier, type PeakBand } from './surge.js';
import type { WeatherProvider, WeatherReading } from './weather.js';
import type { TtlStringKv } from '@faltu/utils/kv';
import { filterAvailableRiders, isRiderAvailable, type AvailabilityKv } from './availability.js';

/** Plain string-KV for 5-min zone surge cache (Redis in monolith). */
export type SurgeCacheKv = TtlStringKv;

/** KV for rider surge acceptance history (rolling window of recent offers). */
export type SurgeAcceptanceKv = TtlStringKv;
import { createBatchCollector, type BatchCollector } from './collector.js';
import { solveBatchAssignment } from './batch.js';

export type { LatLng, LocationKv, RiderLocation };

/** Orders still on a rider (count toward load). */
const ACTIVE_ORDER_STATUSES = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'] as const;
/** Terminal statuses that make up a rider's delivery history. */
const TERMINAL_ASSIGNMENT_STATUSES = ['DELIVERED', 'FAILED_DELIVERY', 'RETURNED'] as const;

export interface RiderHistoryItem {
  id: string;
  orderId: string;
  status: string;
  storeId: string;
  totalPaisa: number;
  deliveredAt: string | null;
  updatedAt: string;
}

/**
 * Rider's completed/failed/returned deliveries. Active jobs live on
 * `listMyAssignments`; this is the terminal counterpart for history.
 */
export async function listMyHistory(
  riderId: string,
  opts: { limit?: number } = {},
): Promise<RiderHistoryItem[]> {
  const raw = opts.limit === undefined ? 20 : Math.floor(Number(opts.limit));
  const limit = Number.isFinite(raw) ? Math.min(100, Math.max(1, raw)) : 20;
  const rows = await prisma.dispatchAssignment.findMany({
    where: { riderId, order: { status: { in: [...TERMINAL_ASSIGNMENT_STATUSES] } } },
    orderBy: { updatedAt: 'desc' },
    take: limit,
    include: {
      order: { select: { id: true, storeId: true, totalPaisa: true, status: true, deliveredAt: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    orderId: r.orderId,
    status: r.order.status,
    storeId: r.order.storeId,
    totalPaisa: r.order.totalPaisa,
    deliveredAt: r.order.deliveredAt ? r.order.deliveredAt.toISOString() : null,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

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

export interface DispatchServiceDeps {
  transitionOrder?: TransitionOrder;
  /** Default rider when body omits riderId and pool is empty (demo seed). */
  defaultRiderId?: string;
  /** When true, no synthetic rider, offline rider, or unknown identity may be assigned. */
  requireLiveRiderSignals?: boolean;
  /** Persisted rider-role identity check injected by the composition root. */
  isPersistedRiderIdentity?: (riderId: string) => Promise<boolean>;
  /**
   * Rider pool for least-load auto-assign when riderId is omitted.
   * Stage 2 lite — balances active jobs (+ distance when locations known).
   */
  riderPool?: string[];
  /** Optional Redis (or other) KV for rider GPS; in-memory fallback. */
  locationKv?: LocationKv;
  /**
   * KV for rider online/offline availability. Missing → availability is not
   * enforced (every pool rider is dispatchable), so demo seeds keep working.
   */
  availabilityKv?: AvailabilityKv;
  /** Phase 2: geohash-bucket index for sub-100ms neighbor ranking. */
  geoIndexKv?: GeoBucketKv;
  /** H3 geo-indexing: res-9 hex membership for nearest-rider kRing queries. */
  h3IndexKv?: GeoBucketKv;
  /** Store lat/lng for distance-aware auto-assign (defaults to demo Gurgaon). */
  storeAnchor?: LatLng;
  /** Geo index coverage for auto-assign candidate ranking (km). */
  geoNearRadiusKm?: number;
  /** Stage 5 lite — feature flag gate (missing = allow). */
  isFeatureEnabled?: (key: string) => Promise<boolean>;
  /** Delivery Matching: zone surge multiplier (Dynamic Pricing seam). Default 1.0. */
  getSurgeMultiplier?: () => Promise<number>;
  /**
   * IANA timezone for surge peak-hour resolution (multi-city config; the
   * anchor city's zone). Missing → server-local hour (legacy behavior).
   */
  timeZone?: string;
  /**
   * Per-city surge peak bands for a zone cell (multi-city config). Null or
   * missing → DEFAULT_PEAK_BANDS.
   */
  peakBandsForCell?: (cell: string) => Promise<PeakBand[] | null | undefined>;
  /**
   * Delivery Matching: per-zone surge multiplier for the order's store cell
   * (CONTEXT.md SurgeEvent). Missing → `getSurgeMultiplier` global value.
   */
  getZoneSurgeMultiplier?: (storeCell: string) => Promise<number>;
  /** Resolve a store's coords for zone bucketing (missing → storeAnchor cell). */
  getStoreLocation?: (storeId: string) => Promise<LatLng | null>;
  /** Delivery Matching: rider rating 0–5 (Ratings seam). Default null → neutral factor. */
  getRiderRating?: (riderId: string) => Promise<number | null>;
  /**
   * Peak-hour predicate for the batch collector (DELIVERY_MATCHING.md).
   * Missing → surge multiplier ≥ PEAK_BATCH_SURGE.
   */
  isPeakHour?: () => Promise<boolean>;
  /**
   * ETA provider seam (DELIVERY_MATCHING.md Valhalla): minutes between two
   * points. Missing → haversine straight-line proxy (city speed).
   */
  etaProvider?: (from: LatLng, to: LatLng) => Promise<number>;
  /** Redis KV for 5-min precomputed zone surge cache (DYNAMIC_PRICING.md). */
  surgeCacheKv?: SurgeCacheKv;
  /**
   * Weather feed (DYNAMIC_PRICING.md weather_factor): current rain at the
   * anchor city coords. Null/missing/rejecting → dry (factor 1.0).
   */
  weatherAt?: WeatherProvider;
  /** KV for rider surge acceptance history (rolling window). */
  surgeAcceptanceKv?: SurgeAcceptanceKv;
  /** Called when no rider reaches GOOD_MATCH_SCORE after radius expansion. */
  escalateToOps?: (orderId: string, reason: string, bestScore: number) => Promise<void>;
  /** KV for the Ops escalation log (get/set of `dispatch:escalations`). Missing → not stored. */
  escalationKv?: { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> };
  /** Timeout penalty counts per rider (expired offers). Missing → no score dock. */
  getPenaltyCount?: (riderId: string) => Promise<number>;
  /** Called when an offer expires (timeout) to penalize the rider's score. */
  penalizeOnTimeout?: (riderId: string, orderId: string) => Promise<void>;
  /**
   * Stage A4.4 — high-priority push to the rider on a fresh PACKED → ASSIGNED
   * (assign or offer-accept). Missing → no push (polling UIs still work).
   */
  notifyRiderOnAssign?: (riderId: string, orderId: string) => Promise<void>;
  /**
   * Optional domain-event sink (Redpanda integration, roadmap Phase 3):
   * emits `location.ping` after a validated GPS fix is stored. Missing → no
   * bus traffic; Redis location + indexes stay authoritative.
   */
  busEvents?: BusEvents;
  /**
   * Customer tracking seam: called after a validated fix is stored, with the
   * rider and the fix. The composition root relays it to the buyer of the
   * order this rider is working on — and to nobody else. Missing → no relay.
   */
  onRiderLocation?: (
    riderId: string,
    loc: { lat: number; lng: number; updatedAt: string; vehicleType?: string },
  ) => Promise<void>;
  /**
   * Dispatch telemetry seam (Stage 1 W5). The composition root turns these
   * into counters; the dispatch module never counts on its own.
   */
  onDispatchSignal?: (signal: DispatchSignal) => Promise<void>;
}

/** Dispatch telemetry events the composition root can count. */
export type DispatchSignal =
  /** The assigned rider stopped reporting while the order was in transit. */
  | { kind: 'RIDER_OFFLINE'; orderId: string; riderId: string }
  /** Ops force-assigned an escalated order to another rider. */
  | { kind: 'REASSIGNED'; orderId: string; previousRiderId: string | null; riderId: string };

/** Domain-event sink contract (structural match with @faltu/modules/event-bus). */
export interface BusEvents {
  emit(event: string, data: unknown): Promise<void>;
}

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
    /**
     * W6 scoping: only orders whose dispatch assignment belongs to this rider.
     * A rider is not staff of any store — without this the queue exposed every
     * store's order ids, buyer ids and amounts.
     */
    assignedRiderId?: string;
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
      ...(opts.assignedRiderId ? { dispatch: { riderId: opts.assignedRiderId } } : {}),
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
 * Authorization for the assignment summary route. Assignment IDs are not
 * secrets: every read must be bound to the order owner, active store staff,
 * or the currently assigned rider. GPS is not returned by this route.
 */
export async function canViewAssignment(orderId: string, user: AuthPayload): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { buyerId: true, storeId: true },
  });
  if (!order) return false;

  if (user.role === 'admin' || user.role === 'support') return true;
  if (user.role === 'buyer') return order.buyerId === user.sub;

  if (user.role === 'rider') {
    const assignment = await prisma.dispatchAssignment.findUnique({
      where: { orderId },
      select: { riderId: true },
    });
    return assignment?.riderId === user.sub;
  }

  if (user.role === 'partner') {
    const store = await prisma.store.findUnique({
      where: { id: order.storeId },
      select: { partnerId: true },
    });
    return store?.partnerId === user.sub;
  }

  if (user.role === 'manager' && user.storeId === order.storeId) {
    const staff = await prisma.staff.findFirst({
      where: { userId: user.sub, role: user.role, storeId: order.storeId, active: true },
      select: { id: true },
    });
    return Boolean(staff);
  }

  return false;
}

/** Buyer may read GPS only for a rider currently assigned to one of their orders. */
export async function riderAssignedToBuyer(buyerId: string, riderId: string): Promise<boolean> {
  const row = await prisma.dispatchAssignment.findFirst({
    where: { riderId, order: { buyerId } },
    select: { id: true },
  });
  return Boolean(row);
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

/** Validate immediately before BOTH manual assignment and offer acceptance.
 * An offer may become stale while the rider loses presence or permissions.
 * No write to DispatchAssignment/DispatchOffer is allowed before this check.
 */
async function assertLiveAssignmentCandidate(
  riderId: string,
  order: { storeId: string; deliveryLat: number | null; deliveryLng: number | null },
  deps: DispatchServiceDeps,
): Promise<void> {
  if (!deps.requireLiveRiderSignals) return;
  if (!deps.isPersistedRiderIdentity || !(await deps.isPersistedRiderIdentity(riderId))) {
    throw conflict('Rider identity is not authorized for dispatch', { code: 'RIDER_NOT_ELIGIBLE' });
  }
  if (!deps.availabilityKv || !(await isRiderAvailable(deps.availabilityKv, riderId))) {
    throw conflict('Rider has no current online heartbeat', { code: 'RIDER_NOT_AVAILABLE' });
  }
  const storePoint = deps.getStoreLocation ? await deps.getStoreLocation(order.storeId) : null;
  if (
    !storePoint || !Number.isFinite(storePoint.lat) || !Number.isFinite(storePoint.lng) ||
    order.deliveryLat == null || order.deliveryLng == null ||
    !Number.isFinite(order.deliveryLat) || !Number.isFinite(order.deliveryLng)
  ) {
    throw conflict('Store and delivery coordinates are required for live assignment', {
      code: 'DELIVERY_COORDINATES_MISSING',
    });
  }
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

  // Demo identity is only acceptable in a local fixture. A live assignment
  // needs an explicit, persisted rider-role user who is actively online.
  const resolvedRider = deps.requireLiveRiderSignals
    ? riderId
    : (riderId ?? deps.defaultRiderId ?? FALLBACK_RIDER);
  if (!resolvedRider) throw badRequest('riderId required');
  await assertLiveAssignmentCandidate(resolvedRider, order, deps);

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
      // A concurrent assignOrder (sweeper / offer-accept / manual) may have
      // already advanced the order to ASSIGNED between our read and this CAS.
      // That is success, not a failure — treat it as already assigned.
      const fresh = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true } });
      if (fresh?.status !== 'ASSIGNED') {
        throw conflict('Assignment saved but order transition to ASSIGNED failed', {
          code: 'ORDER_TRANSITION_FAILED',
          orderId,
        });
      }
    }
  }

  // Fresh assignment only (PACKED → ASSIGNED): the rider needs the heads-up;
  // re-assigning an already-ASSIGNED order would double-push. Fires for
  // manual, offer-accept and batch/system assignments alike. A rejecting seam
  // propagates — the assignment is already committed; callers (monolith) wrap
  // this in best-effort handling.
  if (order.status === 'PACKED' && deps.notifyRiderOnAssign) {
    await deps.notifyRiderOnAssign(resolvedRider, orderId);
  }

  return mapAssignment(row);
}

async function loadCounts(pool: string[], storeId?: string): Promise<Record<string, number>> {
  const loads: Record<string, number> = {};
  for (const id of pool) loads[id] = 0;
  if (pool.length === 0) return loads;

  const rows = await prisma.dispatchAssignment.findMany({
    where: {
      riderId: { in: pool },
      order: {
        status: { in: [...ACTIVE_ORDER_STATUSES] },
        ...(storeId ? { storeId } : {}),
      },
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

/** H3 res-7 cell of a store's zone (per-store coords via seam, anchor fallback). */
async function storeCellOf(
  storeId: string,
  anchor: LatLng,
  deps: DispatchServiceDeps,
): Promise<string> {
  const loc = deps.getStoreLocation ? await deps.getStoreLocation(storeId) : null;
  const point = loc ?? anchor;
  return latLngToCell(point.lat, point.lng, SURGE_ZONE_RES);
}

function resolvePool(deps: DispatchServiceDeps, forcedRiderId?: string): string[] {
  if (forcedRiderId) return [forcedRiderId];
  if (deps.riderPool && deps.riderPool.length > 0) return [...deps.riderPool];
  if (deps.requireLiveRiderSignals) return [];
  if (deps.defaultRiderId) return [deps.defaultRiderId];
  return [FALLBACK_RIDER];
}

/**
 * Availability gate for dispatch. Riders explicitly offline are excluded. When
 * nobody has ever set availability (`recorded === 0`) the pool passes through —
 * offline is opt-in, not a default that would starve the demo seed. A pool that
 * is empty *because* everyone is offline stays empty (caller escalates).
 */
async function resolveAvailablePool(
  pool: string[],
  deps: DispatchServiceDeps,
): Promise<string[]> {
  if (pool.length === 0) return [];
  if (!deps.availabilityKv) return deps.requireLiveRiderSignals ? [] : pool;
  const { available, recorded } = await filterAvailableRiders(deps.availabilityKv, pool);
  if (deps.requireLiveRiderSignals) return available;
  if (recorded === 0) return pool;
  return available;
}

/** Demand signal: orders waiting on or out with a rider right now. */
const SURGE_ACTIVE_STATUSES = ['PACKED', ...ACTIVE_ORDER_STATUSES] as const;

export interface SurgeStatus {
  multiplier: number;
  activeOrders: number;
  availableRiders: number;
  poolSize: number;
  computedAt: string;
}

/** Wall-clock hour for surge bands: city timezone when wired, server-local otherwise. */
function surgeHour(deps: DispatchServiceDeps, now: Date): number {
  return deps.timeZone ? localHours(now, deps.timeZone) : now.getHours();
}

/**
 * Current zone surge from live demand/supply (DYNAMIC_PRICING.md rule-based
 * threshold). Zone = the configured pool + store anchor city until per-zone
 * keys exist. Wired into Delivery Matching via `getSurgeMultiplier`.
 */
export async function currentSurgeStatus(
  deps: DispatchServiceDeps = {},
  now: Date = new Date(),
): Promise<SurgeStatus> {
  const pool = resolvePool(deps);
  const loads = await loadCounts(pool);
  const idle = pool.filter((id) => (loads[id] ?? 0) === 0).length;
  const activeOrders = await prisma.order.count({
    where: { status: { in: [...SURGE_ACTIVE_STATUSES] } },
  });
  const anchor = deps.storeAnchor ?? DEFAULT_STORE_ANCHOR;
  const weather = await readCityWeather(deps, anchor);
  return {
    multiplier: computeSurgeMultiplier({
      activeOrders,
      availableRiders: idle,
      hour: surgeHour(deps, now),
      rainMm: weather?.rainMm,
    }),
    activeOrders,
    availableRiders: idle,
    poolSize: pool.length,
    computedAt: now.toISOString(),
  };
}

/** Zone aggregation resolution — ~1.2 km cells (CONTEXT.md SurgeEvent sector). */
const SURGE_ZONE_RES = 7;

/** One fail-open weather read per call at the anchor city (null → dry). */
function readCityWeather(deps: DispatchServiceDeps, anchor: LatLng): Promise<WeatherReading | null> {
  if (!deps.weatherAt) return Promise.resolve(null);
  return deps.weatherAt(anchor).catch(() => null);
}

export interface ZoneSurgeRow {
  /** H3 cell id at SURGE_ZONE_RES. */
  cell: string;
  /** Active-fulfilment orders whose store falls in the cell. */
  demand: number;
  /** Idle riders with a fresh fix in the cell. */
  supply: number;
  /** Same rule as the city-wide multiplier, computed per cell. */
  multiplier: number;
}

export interface ZoneSurgeStatus {
  anchorCell: string;
  zones: ZoneSurgeRow[];
  computedAt: string;
}

/**
 * Surge zone detection (CONTEXT.md: Dispatch owns surge zone detection;
 * SurgeEvent = zone + intensity). Buckets active demand (per store coords via
 * `getStoreLocation`, storeAnchor cell fallback) and idle rider supply (live
 * fixes) into H3 res-7 cells, then runs the rule-based multiplier per cell.
 */
export async function zoneSurgeStatus(
  deps: DispatchServiceDeps = {},
  now: Date = new Date(),
): Promise<ZoneSurgeStatus> {
  const pool = resolvePool(deps);
  const loads = await loadCounts(pool);
  const idle = new Set(pool.filter((id) => (loads[id] ?? 0) === 0));
  const supplyByCell = new Map<string, number>();
  const locs = await readRiderLocations(pool, deps.locationKv);
  for (const l of locs) {
    if (!idle.has(l.riderId)) continue;
    const cell = latLngToCell(l.lat, l.lng, SURGE_ZONE_RES);
    supplyByCell.set(cell, (supplyByCell.get(cell) ?? 0) + 1);
  }
  const rows = await prisma.order.findMany({
    where: { status: { in: [...SURGE_ACTIVE_STATUSES] } },
    select: { storeId: true },
  });
  const demandByCell = new Map<string, number>();
  for (const r of rows) {
    const loc = deps.getStoreLocation ? await deps.getStoreLocation(r.storeId) : null;
    const cell = loc ? latLngToCell(loc.lat, loc.lng, SURGE_ZONE_RES) : null;
    if (!cell) continue;
    demandByCell.set(cell, (demandByCell.get(cell) ?? 0) + 1);
  }
  const anchor = deps.storeAnchor ?? DEFAULT_STORE_ANCHOR;
  const anchorCell = latLngToCell(anchor.lat, anchor.lng, SURGE_ZONE_RES);
  // One weather read per call at the anchor city, applied to all zones
  // (ponytail: per-cell forecasts wait on multi-city demand).
  const cityWeather = await readCityWeather(deps, anchor);
  const zones: ZoneSurgeRow[] = [];
  for (const [cell, demand] of demandByCell.entries()) {
    // Per-city band override (multi-city config); null/missing → defaults.
    const cityBands = deps.peakBandsForCell ? await deps.peakBandsForCell(cell) : undefined;
    zones.push({
      cell,
      demand,
      supply: supplyByCell.get(cell) ?? 0,
      multiplier: computeSurgeMultiplier({
        activeOrders: demand,
        availableRiders: supplyByCell.get(cell) ?? 0,
        hour: surgeHour(deps, now),
        rainMm: cityWeather?.rainMm,
        peakBands: cityBands ?? undefined,
      }),
    });
  }
  zones.sort((a, b) => b.multiplier - a.multiplier || b.demand - a.demand);
  return { anchorCell, zones, computedAt: now.toISOString() };
}
/** Precompute zone surge cache for all cells (DYNAMIC_PRICING.md 5-min cache). */
export async function precomputeZoneSurgeCache(
  deps: DispatchServiceDeps = {},
  now: Date = new Date(),
): Promise<number> {
  if (!deps.surgeCacheKv) return 0;
  const status = await zoneSurgeStatus(deps, now);
  let cached = 0;
  for (const zone of status.zones) {
    const key = `surge:zone:${zone.cell}`;
    const value = JSON.stringify({
      multiplier: zone.multiplier,
      demand: zone.demand,
      supply: zone.supply,
      validUntil: new Date(now.getTime() + 5 * 60 * 1000).toISOString(),
    });
    await deps.surgeCacheKv.set(key, value, 300);
    cached++;
  }
  return cached;
}

/** B.3 Predictive Rider Pre-Positioning: k-ring census radius around a zone centroid. */
const REPOSITION_K_RING = 2;

export interface RepositionRiderNear {
  riderId: string;
  distanceKm: number;
  currentCell: string;
}

export interface RepositionHotZone {
  cell: string;
  multiplier: number;
  demandScore: number;
  ridersNear: RepositionRiderNear[];
}

export interface RepositionTarget {
  cell: string;
  /** Res-9 dispatch-resolution hex at the zone centroid — where riders should stage. */
  centroidCell: string;
}

export interface RepositionSuggestion {
  hotZones: RepositionHotZone[];
  repositionTargets: RepositionTarget[];
}

/**
 * B.3 Predictive Rider Pre-Positioning — advisory, read-only. Ranks surge
 * zones by multiplier (>= minDemandMultiplier), censuses idle riders in the
 * k-ring around each zone centroid; zones with zero idle riders nearby are
 * reposition targets. Actuation (moving riders to `centroidCell`) is a caller
 * seam.
 */
export async function suggestRepositioning(
  deps: DispatchServiceDeps = {},
  opts: { minDemandMultiplier?: number; limit?: number } = {},
): Promise<RepositionSuggestion> {
  const minMultiplier = opts.minDemandMultiplier ?? 1.5;
  const limit = opts.limit ?? 10;
  const { zones } = await zoneSurgeStatus(deps);
  const hot = zones.filter((z) => z.multiplier >= minMultiplier).slice(0, limit);
  const hotZones: RepositionHotZone[] = [];
  const repositionTargets: RepositionTarget[] = [];
  for (const zone of hot) {
    const [cLat, cLng] = cellToLatLng(zone.cell);
    const centroid = { lat: cLat, lng: cLng };
    const near = await findNearestRidersH3(centroid, REPOSITION_K_RING, deps);
    const loads = await loadCounts(near.map((r) => r.riderId));
    const idle = near.filter((r) => (loads[r.riderId] ?? 0) === 0);
    if (idle.length === 0) {
      repositionTargets.push({
        cell: zone.cell,
        centroidCell: latLngToCell(centroid.lat, centroid.lng, H3_DISPATCH_RESOLUTION),
      });
    } else {
      hotZones.push({
        cell: zone.cell,
        multiplier: zone.multiplier,
        demandScore: zone.demand,
        ridersNear: idle.map((r) => ({
          riderId: r.riderId,
          distanceKm: Math.round(haversineKm(centroid, r) * 1000) / 1000,
          currentCell: latLngToCell(r.lat, r.lng, H3_DISPATCH_RESOLUTION),
        })),
      });
    }
  }
  return { hotZones, repositionTargets };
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
  const pool = riderId
    ? resolvePool(deps, riderId)
    : await resolveAvailablePool(resolvePool(deps, riderId), deps);
  if (pool.length === 0) return [];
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

/** Offer TTL — rider must answer inside this window, else EXPIRED. */
export const OFFER_TTL_MS = 30_000;

interface OfferRow {
  id: string;
  orderId: string;
  riderId: string;
  status: string;
  score?: number | null;
  factors?: unknown;
  expiresAt: Date;
  createdAt: Date;
}

/** Peak-mode batch: surge multiplier at/above this gates the collector. */
export const PEAK_BATCH_SURGE = 1.5;

let batchPeakOverride: boolean | null = null;

function isPeakForBatch(deps: DispatchServiceDeps): Promise<boolean> {
  if (batchPeakOverride !== null) return Promise.resolve(batchPeakOverride);
  if (deps.isPeakHour) return deps.isPeakHour();
  // Fail-open: surge unavailable → immediate offer path (peak is advisory).
  return currentSurgeStatus(deps)
    .then((s) => s.multiplier >= PEAK_BATCH_SURGE)
    .catch(() => false);
}

const batchCollectors = new WeakMap<DispatchServiceDeps, BatchCollector>();

/**
 * Per-deps singleton collector: buffers dispatch jobs during peak, flushes
 * through the Hungarian solver after the 500ms window.
 */
export function batchCollectorFor(deps: DispatchServiceDeps): BatchCollector {
  let c = batchCollectors.get(deps);
  if (!c) {
    c = createBatchCollector({
      isPeak: () => isPeakForBatch(deps),
      solve: async (jobs) => {
        const assignment = solveBatchAssignment(jobs.map((j) => j.candidates));
        for (let i = 0; i < jobs.length; i++) {
          const idx = assignment[i];
          const rider = idx !== undefined && idx >= 0 ? jobs[i]!.candidates[idx] : undefined;
          try {
            await assignOrder(jobs[i]!.orderId, rider?.riderId, 'system-batch', deps);
          } catch (error) {
            // A queued order can be packed when enqueued and progress through
            // delivery before the peak-window flush runs. That is a normal
            // stale-job race, not a reason to reject the entire batch.
            if (
              error instanceof AppError &&
              (error.details as { code?: string } | undefined)?.code === 'INVALID_DISPATCH_STATUS'
            ) {
              continue;
            }
            throw error;
          }
        }
      },
    });
    batchCollectors.set(deps, c);
  }
  return c;
}

/** Enqueue a dispatch job (peak → batch window; otherwise immediate solve). */
export async function enqueueBatchAssignment(
  orderId: string,
  candidates: import('./matching.js').RiderScore[],
  deps: DispatchServiceDeps = {},
): Promise<void> {
  await batchCollectorFor(deps).enqueue({ orderId, candidates });
}

/** Force-flush the pending window (ops / tests). */
export async function flushBatchAssignments(
  deps: DispatchServiceDeps = {},
): Promise<{ assigned: number }> {
  return batchCollectorFor(deps).flush();
}

export async function batchCollectorStatus(
  deps: DispatchServiceDeps = {},
): Promise<import('./collector.js').BatchStatus> {
  return batchCollectorFor(deps).status();
}

export function setBatchPeakOverride(deps: DispatchServiceDeps, peak: boolean | null): void {
  batchPeakOverride = peak;
  batchCollectorFor(deps).setPeakOverride(peak);
}

/** Lazy expiry — ponytail: no timer job; any read sweeps stale OFFERED rows. */
export async function expireStaleOffers(
  deps: DispatchServiceDeps = {},
): Promise<number> {
  const expired = await prisma.dispatchOffer.findMany({
    where: { status: 'OFFERED', expiresAt: { lt: new Date() } },
    select: { riderId: true, orderId: true },
  });
  if (expired.length === 0) return 0;
  const res = await prisma.dispatchOffer.updateMany({
    where: { status: 'OFFERED', expiresAt: { lt: new Date() } },
    data: { status: 'EXPIRED' },
  });
  if (deps.penalizeOnTimeout) {
    for (const e of expired) {
      try {
        await deps.penalizeOnTimeout(e.riderId, e.orderId);
      } catch {
        /* best effort */
      }
    }
  }
  return res.count;
}

function mapOfferRow(row: OfferRow): DispatchOffer {
  return {
    id: row.id,
    orderId: row.orderId,
    riderId: row.riderId,
    status: row.status,
    score: row.score ?? null,
    factors: row.factors ?? null,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Candidate GPS enrichment should be centered on the order's actual outlet.
 * The configured city anchor remains a legacy fallback for stores without coords.
 */
export function riderCandidateLookupAnchor(
  storePoint: LatLng | null | undefined,
  fallbackAnchor: LatLng,
): LatLng {
  return storePoint ?? fallbackAnchor;
}

/**
 * Gather the six Delivery Matching factors for a pool (docs/DELIVERY_MATCHING.md).
 * Missing signals stay null → neutral 0.5 in normalization, never a silent zero.
 */
async function gatherFactorInputs(
  pool: string[],
  storeId: string,
  anchor: LatLng,
  deps: DispatchServiceDeps,
  radiusKm: number,
  /** The order's store coords (null = store has none → fall back to the anchor). */
  storePoint?: LatLng | null,
  /** The buyer's drop-off (null = the order has no destination). */
  dropoff?: LatLng | null,
): Promise<RiderFactorInput[]> {
  const locById = new Map<string, RiderLocation>();
  if (deps.geoIndexKv) {
    const lookupAnchor = riderCandidateLookupAnchor(storePoint, anchor);
    const near = await findNearbyRiders(lookupAnchor, radiusKm, deps.geoIndexKv, pool.length);
    for (const l of near) locById.set(l.riderId, l);
  }
  for (const id of pool) {
    if (!locById.has(id)) {
      const loc = await readRiderLocation(id, deps.locationKv);
      if (loc) locById.set(id, loc);
    }
  }
  // Aggregate rider history in PostgreSQL. Loading every DispatchAssignment
  // row for a veteran rider made every offer slower as the table grew. The
  // matching factors need only last assignment time and per-store counts.
  const [lastAssignments, storeFamiliarity] = await Promise.all([
    prisma.dispatchAssignment.groupBy({
      by: ['riderId'],
      where: { riderId: { in: pool } },
      _max: { createdAt: true },
    }),
    prisma.dispatchAssignment.groupBy({
      by: ['riderId'],
      where: { riderId: { in: pool }, order: { storeId } },
      _count: { _all: true },
    }),
  ]);
  const lastAt = new Map<string, number>();
  const familiarity = new Map<string, number>();
  for (const row of lastAssignments) {
    if (row.riderId && row._max.createdAt) {
      lastAt.set(row.riderId, row._max.createdAt.getTime());
    }
  }
  for (const row of storeFamiliarity) {
    if (row.riderId) familiarity.set(row.riderId, row._count._all);
  }
  const idleMin = pool.map((id) =>
    lastAt.has(id) ? (Date.now() - lastAt.get(id)!) / 60_000 : null,
  );
  // Never-assigned rider = waited longest (fairness), not "unknown".
  const knownIdle = idleMin.filter((v): v is number => v != null);
  const maxIdle = knownIdle.length > 0 ? Math.max(...knownIdle) : null;
  const surge = deps.getSurgeMultiplier ? await deps.getSurgeMultiplier() : 1.0;
  const zoneSurge = deps.getZoneSurgeMultiplier
    ? await deps.getZoneSurgeMultiplier(await storeCellOf(storeId, anchor, deps))
    : null;
  const surgeMultiplier = zoneSurge ?? surge;
  // Fetch surge acceptance rates for all riders in pool.
  const acceptanceRate = new Map<string, number>();
  if (deps.surgeAcceptanceKv) {
    for (const riderId of pool) {
      const key = `surge:acceptance:${riderId}`;
      try {
        const raw = await deps.surgeAcceptanceKv.get(key);
        if (raw) {
          const history: boolean[] = JSON.parse(raw);
          const accepted = history.filter((v) => v).length;
          acceptanceRate.set(riderId, history.length > 0 ? accepted / history.length : 0.5);
        }
      } catch {
        /* ignore parse errors */
      }
    }
  }
  const etaMin = deps.etaProvider
    ? (a: LatLng, b: LatLng) => deps.etaProvider!(a, b)
    : async (a: LatLng, b: LatLng) => kmToEtaMin(haversineKm(a, b));
  // Travel time is measured from the order's real store, not the city anchor.
  const pickup = storePoint ?? anchor;
  return Promise.all(
    pool.map(async (riderId, i) => {
      const loc = locById.get(riderId);
      return {
        riderId,
        etaToStoreMin: loc ? await etaMin(pickup, loc) : null,
        // Per-rider travel time to the customer's drop-off. A constant
        // (store→buyer) was the same for every rider, so the factor could
        // never rank anyone — null when either side is unknown.
        etaToBuyerMin:
          loc && dropoff ? await etaMin(loc, dropoff) : null,
        surgeMultiplier,
        rating: deps.getRiderRating ? await deps.getRiderRating(riderId) : null,
        minsSinceLastAssignment: idleMin[i] ?? maxIdle,
        storeFamiliarity: familiarity.get(riderId) ?? 0,
        surgeAcceptanceRate: acceptanceRate.get(riderId) ?? null,
      };
    }),
  );
}

/** Escalation log key + cap (Ops surface: GET /dispatch/escalations). */
export const ESCALATIONS_KEY = 'dispatch:escalations';
export const ESCALATIONS_CAP = 50;

export interface EscalationEvent {
  id: string;
  orderId: string;
  reason: string;
  bestScore: number;
  at: string;
  /** Ops handling (resolveEscalation). */
  resolvedAt?: string;
  resolvedBy?: string;
  note?: string;
}

/** Append an escalation to the Ops log (newest-first, capped). Best-effort. */
export async function recordEscalation(
  deps: Pick<DispatchServiceDeps, 'escalationKv'>,
  e: Omit<EscalationEvent, 'id' | 'at'>,
): Promise<void> {
  if (!deps.escalationKv) return;
  try {
    const raw = JSON.parse((await deps.escalationKv.get(ESCALATIONS_KEY)) ?? '[]') as EscalationEvent[];
    raw.unshift({ ...e, id: randomUUID(), at: new Date().toISOString() });
    await deps.escalationKv.set(ESCALATIONS_KEY, JSON.stringify(raw.slice(0, ESCALATIONS_CAP)));
  } catch {
    // log is best-effort — never break the offer path
  }
}

/** Ops surface: recent escalations, newest-first. */
export async function listEscalations(
  deps: Pick<DispatchServiceDeps, 'escalationKv'>,
): Promise<EscalationEvent[]> {
  if (!deps.escalationKv) return [];
  try {
    return JSON.parse((await deps.escalationKv.get(ESCALATIONS_KEY)) ?? '[]') as EscalationEvent[];
  } catch {
    return [];
  }
}

/** Ops: mark an escalation handled (idempotent — resolving twice is a no-op). */
export async function resolveEscalation(
  deps: Pick<DispatchServiceDeps, 'escalationKv'>,
  id: string,
  resolvedBy: string,
  note?: string,
): Promise<EscalationEvent> {
  if (!deps.escalationKv) throw notFound('Escalation');
  const list = await listEscalations(deps);
  const ev = list.find((e) => e.id === id);
  if (!ev) throw notFound('Escalation');
  if (!ev.resolvedAt) {
    ev.resolvedAt = new Date().toISOString();
    ev.resolvedBy = resolvedBy;
    if (note) ev.note = note;
    try {
      await deps.escalationKv.set(ESCALATIONS_KEY, JSON.stringify(list));
    } catch {
      // best effort — log must never break ops
    }
  }
  return ev;
}

/**
 * Ops: force-assign the escalated order to a chosen rider and close the
 * escalation in one step. Already-resolved → conflict (use POST /dispatch/
 * assign directly for re-assigns). Assignment runs first — a failed assign
 * leaves the escalation open.
 */
export async function reassignEscalation(
  deps: DispatchServiceDeps,
  id: string,
  riderId: string,
  actorId: string,
  note?: string,
): Promise<{ escalation: EscalationEvent; assignment: DispatchAssignment }> {
  if (!deps.escalationKv) throw notFound('Escalation');
  const list = await listEscalations(deps);
  const ev = list.find((e) => e.id === id);
  if (!ev) throw notFound('Escalation');
  if (ev.resolvedAt) {
    throw conflict('Escalation already resolved — use POST /dispatch/assign to re-assign', {
      code: 'ESCALATION_RESOLVED',
      escalationId: id,
    });
  }
  // The rider who held the order before this call (for the telemetry signal).
  const before = await prisma.dispatchAssignment.findUnique({
    where: { orderId: ev.orderId },
    select: { riderId: true },
  });
  const previousRiderId = before?.riderId ?? null;
  const assignment = await assignOrder(ev.orderId, riderId, actorId, deps);
  ev.resolvedAt = new Date().toISOString();
  ev.resolvedBy = actorId;
  ev.note = note ?? `reassigned to ${riderId}`;
  try {
    await deps.escalationKv.set(ESCALATIONS_KEY, JSON.stringify(list));
  } catch {
    // best effort — log must never break ops
  }
  // Telemetry: the rider who lost the order and the one who got it.
  if (deps.onDispatchSignal) {
    try {
      await deps.onDispatchSignal({
        kind: 'REASSIGNED',
        orderId: ev.orderId,
        previousRiderId,
        riderId,
      });
    } catch {
      // telemetry must never break ops
    }
  }
  return { escalation: ev, assignment };
}

/**
 * Offline-rider sweeper (Stage 1 W5, E2E_TEST_PLAN F5). A rider that drops
 * off the network mid-delivery leaves the order in PICKED_UP / IN_TRANSIT with
 * nobody moving it — the assignment row says "assigned", the rider says
 * nothing. The order state is left alone (the rider may come back and the
 * state must converge, not be rewritten), but ops gets an escalation so a
 * human can reassign.
 *
 * "Offline" = no fresh GPS ping: the location key expired (TTL 60s) or the
 * last fix is older than the threshold. An order is escalated at most once per
 * dedupe window, so a rider who stays dark does not flood the ops log.
 */
export const OFFLINE_RIDER_GRACE_MS = 3 * 60_000;

export async function sweepOfflineDeliveries(
  deps: DispatchServiceDeps = {},
  opts: { graceMs?: number; take?: number } = {},
): Promise<number> {
  const graceMs = opts.graceMs ?? OFFLINE_RIDER_GRACE_MS;
  const rows = await prisma.order.findMany({
    where: {
      status: { in: ['PICKED_UP', 'IN_TRANSIT'] },
      dispatch: { is: { riderId: { not: null } } },
    },
    select: { id: true, dispatch: { select: { riderId: true } } },
    take: opts.take ?? 50,
  });
  if (rows.length === 0) return 0;
  const escalations = await listEscalations(deps);
  const dedupeMs = 5 * 60_000;
  const now = Date.now();
  const alreadyEscalated = new Set(
    escalations
      .filter(
        (e) =>
          e.reason === 'RIDER_OFFLINE_MID_DELIVERY' &&
          now - new Date(e.at).getTime() < dedupeMs,
      )
      .map((e) => e.orderId),
  );
  let escalated = 0;
  for (const row of rows) {
    const riderId = row.dispatch?.riderId;
    if (!riderId) continue;
    if (alreadyEscalated.has(row.id)) continue;
    const loc = await readRiderLocation(riderId, deps.locationKv);
    const lastFix = loc ? Date.parse(loc.updatedAt) : NaN;
    const offline = !loc || !Number.isFinite(lastFix) || now - lastFix > graceMs;
    if (!offline) continue;
    await recordEscalation(deps, {
      orderId: row.id,
      reason: 'RIDER_OFFLINE_MID_DELIVERY',
      bestScore: 0,
    });
    if (deps.escalateToOps) {
      try {
        await deps.escalateToOps(row.id, 'RIDER_OFFLINE_MID_DELIVERY', 0);
      } catch {
        // the ops channel must never break the sweep
      }
    }
    if (deps.onDispatchSignal) {
      try {
        await deps.onDispatchSignal({ kind: 'RIDER_OFFLINE', orderId: row.id, riderId });
      } catch {
        // telemetry must never break the sweep
      }
    }
    escalated += 1;
  }
  return escalated;
}

/**
 * Open an offer for one order to the best-matched pool riders.
 * Delivery Matching (docs/DELIVERY_MATCHING.md): weighted RiderScore ranking,
 * riders < 0.2 dropped unless no option, radius expands once if best < 0.5.
 */
export async function createOffers(
  orderId: string,
  _poolHint?: string[],
  deps: DispatchServiceDeps = {},
  forcedRiderId?: string,
): Promise<DispatchOffer[]> {
  const hintedPool = _poolHint && _poolHint.length > 0 ? _poolHint : resolvePool(deps, forcedRiderId);
  // Local/demo ops can force a rider, but live traffic requires a current
  // presence heartbeat and a persisted rider-role identity for every offer.
  const availablePool = forcedRiderId && !deps.requireLiveRiderSignals
    ? hintedPool
    : await resolveAvailablePool(hintedPool, deps);
  const pool = deps.requireLiveRiderSignals
    ? deps.isPersistedRiderIdentity
      ? (await Promise.all(availablePool.map(async (id) => ({
          id,
          approved: await deps.isPersistedRiderIdentity!(id),
        })))).filter((row) => row.approved).map((row) => row.id)
      : []
    : availablePool;
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      storeId: true,
      // The travel-time inputs: the store's own coords and the buyer's dropoff.
      deliveryLat: true,
      deliveryLng: true,
      dispatch: { select: { id: true, status: true } },
      store: { select: { lat: true, lng: true } },
    },
  });
  if (!order) throw notFound('Order');
  if (order.status !== 'PACKED') {
    throw conflict(`Order must be PACKED to offer (got ${order.status})`, {
      code: 'INVALID_DISPATCH_STATUS',
      status: order.status,
    });
  }
  // Assignment-first safety (Phase 3): an order with a committed
  // DispatchAssignment must never re-enter the offer pool — the assignment
  // create inside acceptOffer would reject every accept onto the unique
  // DispatchAssignment.orderId, leaving riders holding phantom offers. Ops
  // re-assign goes through assignOrder's riderId upsert instead. (Unit tests
  // that mock the order find return no `dispatch` key → guard stays open.)
  if (order.dispatch) {
    throw conflict('Assignment already exists for this order', {
      code: 'ASSIGNMENT_EXISTS',
      status: order.status,
    });
  }
  if (pool.length === 0) {
    if (deps.escalateToOps) {
      await recordEscalation(deps, { orderId, reason: 'NO_AVAILABLE_RIDER', bestScore: 0 });
      await deps.escalateToOps(orderId, 'NO_AVAILABLE_RIDER', 0);
    }
    return [];
  }
  const anchor = deps.storeAnchor ?? DEFAULT_STORE_ANCHOR;
  const radiusKm = deps.geoNearRadiusKm ?? GEO_NEAR_RADIUS_KM;
  const surgeFactor = deps.getSurgeMultiplier ? await deps.getSurgeMultiplier() : 1.0;
  const loads = await loadCounts(pool);
  const idleCount = pool.filter((id) => (loads[id] ?? 0) === 0).length;
  const fleetUtilization = pool.length > 0 ? (pool.length - idleCount) / pool.length : 1.0;
  const hour = new Date().getHours();
  const timeoutPenalties: Record<string, number> = {};
  if (deps.getPenaltyCount) {
    for (const id of pool) {
      try {
        timeoutPenalties[id] = await deps.getPenaltyCount(id);
      } catch {
        timeoutPenalties[id] = 0;
      }
    }
  }
  // Travel-time inputs: the order's real store coords + the buyer's drop-off.
  const storePoint: LatLng | null =
    order.store?.lat != null && order.store?.lng != null
      ? { lat: order.store.lat, lng: order.store.lng }
      : null;
  const dropoff: LatLng | null =
    order.deliveryLat != null && order.deliveryLng != null
      ? { lat: order.deliveryLat, lng: order.deliveryLng }
      : null;
  if (deps.requireLiveRiderSignals && (!storePoint || !dropoff)) {
    if (deps.escalateToOps) {
      await recordEscalation(deps, { orderId, reason: 'DELIVERY_COORDINATES_MISSING', bestScore: 0 });
      await deps.escalateToOps(orderId, 'DELIVERY_COORDINATES_MISSING', 0);
    }
    return [];
  }
  let ranked = rankCandidates(
    await gatherFactorInputs(pool, order.storeId, anchor, deps, radiusKm, storePoint, dropoff),
    { surgeFactor, fleetUtilization, hour, timeoutPenalties },
  );
  // Doc thresholds: no rider > 0.5 → expand radius by 1 step and retry once.
  if (ranked.length > 0 && ranked[0]!.score < GOOD_MATCH_SCORE && deps.geoIndexKv) {
    const wider = rankCandidates(
      await gatherFactorInputs(pool, order.storeId, anchor, deps, radiusKm * 2, storePoint, dropoff),
      { surgeFactor, fleetUtilization, hour, timeoutPenalties },
    );
    if ((wider[0]?.score ?? 0) > ranked[0]!.score) ranked = wider;
  }
  // Escalate to Ops if still no good match after expansion (DELIVERY_MATCHING.md) —
  // "no rider with score > 0.5": a neutral 0.5 rider (no GPS/rating data) or a
  // penalized pool is not a good match either.
  if (ranked[0]!.score <= GOOD_MATCH_SCORE && deps.escalateToOps) {
    const bestScore = ranked[0]!.score;
    await recordEscalation(deps, { orderId, reason: 'NO_GOOD_MATCH', bestScore });
    await deps.escalateToOps(orderId, 'NO_GOOD_MATCH', bestScore);
  }
  // Riders under 0.2 are not dispatched unless no other option exists.
  const eligible = ranked.filter((r) => r.score >= MIN_DISPATCH_SCORE);
  const chosen = eligible.length > 0 ? eligible : ranked.slice(0, 1);
  // Peak mode (DELIVERY_MATCHING.md): withhold offers, batch through the
  // 500ms collector → Hungarian assignment on flush. Empty return = queued.
  if (await isPeakForBatch(deps)) {
    await batchCollectorFor(deps).enqueue({ orderId, candidates: chosen });
    return [];
  }
  const expiresAt = new Date(Date.now() + OFFER_TTL_MS);
  await expireStaleOffers(deps);
  await prisma.dispatchOffer.updateMany({
    where: { orderId, status: 'OFFERED' },
    data: { status: 'WITHDRAWN' },
  });
  const rows = chosen.map((r) => ({
    orderId,
    riderId: r.riderId,
    expiresAt,
    score: Math.round(r.score * 10_000) / 10_000,
    factors: r.factors,
  }));
  try {
    return (await prisma.dispatchOffer.createManyAndReturn({ data: rows })).map(mapOfferRow);
  } catch (e) {
    // @@unique([orderId, riderId]): a spent row (EXPIRED/DECLINED/…) for the same
    // pair blocks the insert — ops re-offer must revive it, not add a second.
    if ((e as { code?: string }).code !== 'P2002') throw e;
  }
  const revived: DispatchOffer[] = [];
  for (const row of rows) {
    const saved = await prisma.dispatchOffer.upsert({
      where: { orderId_riderId: { orderId, riderId: row.riderId } },
      create: row,
      update: {
        status: 'OFFERED',
        score: row.score,
        factors: row.factors,
        expiresAt,
        createdAt: new Date(),
      },
    });
    revived.push(mapOfferRow(saved));
  }
  return revived;
}

/** Rider accepts an offer → order becomes ASSIGNED (first acceptance wins). */
export async function acceptOffer(
  orderId: string,
  riderId: string,
  actorId: string,
  deps: DispatchServiceDeps = {},
): Promise<DispatchOffer> {
  await expireStaleOffers(deps);
  const offer = await prisma.dispatchOffer.findUnique({
    where: { orderId_riderId: { orderId, riderId } },
    include: { order: true },
  });
  if (!offer || offer.status !== 'OFFERED') {
    throw conflict('Offer not found or not open', { code: 'OFFER_NOT_OPEN' });
  }
  if (offer.expiresAt < new Date()) {
    await prisma.dispatchOffer.updateMany({
      where: { id: offer.id, status: 'OFFERED', createdAt: offer.createdAt, expiresAt: offer.expiresAt },
      data: { status: 'EXPIRED' },
    });
    throw conflict('Offer expired', { code: 'OFFER_EXPIRED' });
  }
  if (deps.requireLiveRiderSignals) {
    if (!offer.order) {
      throw conflict('Offer has no persisted order to verify', { code: 'DELIVERY_COORDINATES_MISSING' });
    }
    // Check presence/identity again at accept time, BEFORE claiming the offer.
    await assertLiveAssignmentCandidate(riderId, offer.order, deps);
  }
  // Acquire the unique assignment slot first, then claim the offer in the
  // same transaction. Competing riders serialize on the assignment key rather
  // than each locking their own offer before attempting to withdraw rivals.
  try {
    await prisma.$transaction(async (tx) => {
      await tx.dispatchAssignment.create({
        data: { orderId, riderId, status: 'ASSIGNED' },
      });
      const claim = await tx.dispatchOffer.updateMany({
        where: {
          id: offer.id, status: 'OFFERED', createdAt: offer.createdAt,
          expiresAt: { equals: offer.expiresAt, gte: new Date() },
        },
        data: { status: 'ACCEPTED' },
      });
      if (claim.count !== 1) {
        throw conflict('Offer already taken', { code: 'OFFER_TAKEN' });
      }
      await tx.dispatchOffer.updateMany({
        where: { orderId, status: 'OFFERED', riderId: { not: riderId } },
        data: { status: 'WITHDRAWN' },
      });
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') {
      // Preserve losing-offer semantics, but never overwrite an accepted or
      // freshly reissued offer after an uncertain transaction outcome.
      await prisma.dispatchOffer.updateMany({
        where: { id: offer.id, status: 'OFFERED', createdAt: offer.createdAt, expiresAt: offer.expiresAt },
        data: { status: 'WITHDRAWN' },
      });
      throw conflict('Offer already taken by another rider', { code: 'OFFER_TAKEN' });
    }
    throw e;
  }
  // Record acceptance for surge acceptance rate (rolling window of last 20 offers).
  if (deps.surgeAcceptanceKv) {
    const key = `surge:acceptance:${riderId}`;
    try {
      const raw = await deps.surgeAcceptanceKv.get(key);
      const history: boolean[] = raw ? JSON.parse(raw) : [];
      history.push(true); // true = accepted
      if (history.length > 20) history.shift();
      await deps.surgeAcceptanceKv.set(key, JSON.stringify(history), 86400); // 24h TTL
    } catch {
      /* best effort */
    }
  }
  if (deps.transitionOrder) {
    const updated = await deps.transitionOrder(orderId, 'ASSIGNED', actorId);
    if (!updated) {
      throw conflict('Assignment saved but order transition to ASSIGNED failed', {
        code: 'ORDER_TRANSITION_FAILED',
        orderId,
      });
    }
  }
  // A4.4: fresh acceptance (order was PACKED, not already assigned) → push;
  // mirrors the assignOrder guard so a stale-offer accept cannot double-push.
  if (offer.order?.status === 'PACKED' && deps.notifyRiderOnAssign) {
    await deps.notifyRiderOnAssign(riderId, orderId);
  }
  return {
    id: offer.id,
    orderId,
    riderId,
    status: 'ACCEPTED',
    score: offer.score ?? null,
    factors: offer.factors ?? null,
    expiresAt: offer.expiresAt.toISOString(),
    createdAt: offer.createdAt.toISOString(),
  };
}

/**
 * Stuck-order watchdog (Stage 1 R6, E2E_TEST_PLAN F4). `expireStaleOffers` only
 * runs when somebody touches the offer path — an order whose entire offer pool
 * let their TTLs lapse with no re-offer request would sit PACKED forever.
 * Sweep pass: expire stale offers, find PACKED orders without an assignment
 * whose freshest offer (or pack time, for never-offered orders) is older than
 * the threshold, then re-run `createOffers` (fresh ranking, same ops
 * escalations for empty/bad pools). Re-offers within the 5-min escalation
 * dedupe window are skipped so an unstaffable order cannot flood the ops log.
 */
export async function reofferStuckOrders(
  deps: DispatchServiceDeps = {},
  opts: { thresholdMs?: number; take?: number } = {},
): Promise<number> {
  const thresholdMs = opts.thresholdMs ?? 3 * OFFER_TTL_MS;
  await expireStaleOffers(deps);
  const rows = await prisma.order.findMany({
    where: {
      status: 'PACKED',
      dispatch: { is: null },
      offers: { none: { status: 'OFFERED' } },
    },
    select: {
      id: true,
      updatedAt: true,
      offers: {
        orderBy: { expiresAt: 'desc' },
        take: 1,
        select: { createdAt: true },
      },
    },
    take: opts.take ?? 25,
  });
  const now = Date.now();
  const stale = rows.filter((o) => {
    // Anchor = when the rider-facing offer lifecyle last had a legitimate
    // chance: offer createdAt + TTL (revived rows carry a fresh createdAt), or
    // order pack time for orders never offered at all.
    const anchor = o.offers[0]
      ? o.offers[0]!.createdAt.getTime() + OFFER_TTL_MS
      : o.updatedAt.getTime();
    return anchor < now - thresholdMs;
  });
  if (stale.length === 0) return 0;
  // Escalation dedupe: an order escalated inside the window keeps its ops row
  // but is not re-offered again on every pass (unstaffable orders would spam).
  const escDedupeMs = 5 * 60_000;
  const recentlyEscalated = new Set(
    (await listEscalations(deps))
      .filter(
        (e) =>
          Date.now() - new Date(e.at).getTime() < escDedupeMs &&
          (e.reason === 'NO_AVAILABLE_RIDER' || e.reason === 'NO_GOOD_MATCH'),
      )
      .map((e) => e.orderId),
  );
  let reoffered = 0;
  for (const o of stale) {
    if (recentlyEscalated.has(o.id)) continue;
    try {
      const offers = await createOffers(o.id, undefined, deps);
      reoffered += offers.length > 0 ? 1 : 0;
    } catch {
      // One bad order must never stall the sweep; the next pass retries it.
    }
  }
  return reoffered;
}

/**
 * Assignment reconciliation (Phase 3 crash recovery). `assignOrder` and
 * `acceptOffer` commit the DispatchAssignment row first and run the
 * PACKED→ASSIGNED CAS second — they cannot share one transaction because the
 * CAS lives in @faltu/modules/order, which this module may not import past
 * its injected seam (ADR-013). A hard crash between the two writes strands an
 * order as PACKED-with-assignment: `reofferStuckOrders` skips it
 * (`dispatch: { is: null }`) so the wedge persists until this sweep completes
 * the interrupted transition.
 *
 * Properties: the sweep only completes an existing, still-legal PACKED→ASSIGNED
 * edge (state-machine CAS in the order module); it never writes assignments or
 * offers, so it cannot create a second rider; `transitionOrder` returning null
 * after a concurrent winner gets re-checked (already-ASSIGNED = success); a
 * still-stranded order (e.g. concurrently CANCELLED) resurfaces next pass and
 * is visible to the caller through `{ stalled } > { reconciled }`. Reruns are
 * no-ops once the status has moved.
 */
export interface AssignmentReconcileResult {
  /** PACKED orders seen carrying an assignment. */
  stalled: number;
  /** Orders advanced to ASSIGNED by this pass (incl. concurrent-winner credit). */
  reconciled: number;
}

export async function reconcileStalledAssignments(
  deps: DispatchServiceDeps = {},
): Promise<AssignmentReconcileResult> {
  const wedged = await prisma.order.findMany({
    where: { status: 'PACKED', dispatch: { isNot: null } },
    select: { id: true },
    take: 25,
  });
  let reconciled = 0;
  for (const o of wedged) {
    let updated: { id: string; status: string } | null = null;
    let staleCas = false;
    try {
      updated = deps.transitionOrder
        ? (await deps.transitionOrder(o.id, 'ASSIGNED', 'system:dispatch-reconcile')) as { id: string; status: string } | null
        : null;
    } catch (err) {
      // A lost CAS race is expected under concurrency and is handled by the
      // status re-check below. Unexpected failures are reported through the
      // existing Ops escalation hook without aborting the rest of the sweep.
      const code = err instanceof AppError ? (err.details as { code?: string } | undefined)?.code : undefined;
      staleCas = code === 'STALE_ORDER_VERSION';
      if (!staleCas) {
        try {
          await deps.escalateToOps?.(o.id, 'RECONCILE_FAILED', 0);
        } catch {
          // Escalation is best-effort; reconciliation continues for other orders.
        }
      }
      updated = null;
    }
    if (!updated) {
      // A concurrent reconcile/sweeper may have won the CAS between our find
      // and this call; only count success when the order actually advanced.
      let fresh: { status: string } | null = null;
      try {
        fresh = await prisma.order.findUnique({
          where: { id: o.id },
          select: { status: true },
        }) as { status: string } | null;
      } catch (err) {
        const code = err instanceof AppError ? (err.details as { code?: string } | undefined)?.code : undefined;
        if (code !== 'STALE_ORDER_VERSION') {
          try {
            await deps.escalateToOps?.(o.id, 'RECONCILE_FAILED', 0);
          } catch {
            // Escalation is best-effort; reconciliation continues for other orders.
          }
        }
        fresh = null;
      }
      if (fresh?.status === 'ASSIGNED') reconciled += 1;
      continue;
    }
    reconciled += 1;
  }
  return { stalled: wedged.length, reconciled };
}

/**
 * Rider declines an open offer. Closes only this rider's offer (rivals stay
 * open); order remains PACKED — ops re-offer via `createOffers`, which
 * withdraws survivors and re-ranks the pool.
 */
export async function declineOffer(
  orderId: string,
  riderId: string,
  actorId: string,
  deps: DispatchServiceDeps = {},
): Promise<DispatchOffer> {
  await expireStaleOffers(deps);
  const offer = await prisma.dispatchOffer.findUnique({
    where: { orderId_riderId: { orderId, riderId } },
  });
  if (!offer || offer.status !== 'OFFERED') {
    throw conflict('Offer not found or not open', { code: 'OFFER_NOT_OPEN' });
  }
  if (offer.expiresAt < new Date()) {
    await prisma.dispatchOffer.updateMany({
      where: { id: offer.id, status: 'OFFERED', createdAt: offer.createdAt, expiresAt: offer.expiresAt },
      data: { status: 'EXPIRED' },
    });
    throw conflict('Offer expired', { code: 'OFFER_EXPIRED' });
  }
  const declined = await prisma.dispatchOffer.updateMany({
    where: { id: offer.id, status: 'OFFERED', createdAt: offer.createdAt,
      expiresAt: { equals: offer.expiresAt, gte: new Date() } },
    data: { status: 'DECLINED' },
  });
  if (declined.count !== 1) throw conflict('Offer no longer open', { code: 'OFFER_NOT_OPEN' });
  // Record decline for surge acceptance rate (rolling window of last 20 offers).
  if (deps.surgeAcceptanceKv) {
    const key = `surge:acceptance:${riderId}`;
    try {
      const raw = await deps.surgeAcceptanceKv.get(key);
      const history: boolean[] = raw ? JSON.parse(raw) : [];
      history.push(false); // false = declined
      if (history.length > 20) history.shift();
      await deps.surgeAcceptanceKv.set(key, JSON.stringify(history), 86400); // 24h TTL
    } catch {
      /* best effort */
    }
  }
  return {
    id: offer.id,
    orderId,
    riderId,
    status: 'DECLINED',
    score: offer.score ?? null,
    factors: offer.factors ?? null,
    expiresAt: offer.expiresAt.toISOString(),
    createdAt: offer.createdAt.toISOString(),
  };
}

export async function listMyOffers(
  riderId: string,
  deps: DispatchServiceDeps = {},
): Promise<DispatchOffer[]> {
  await expireStaleOffers(deps);
  const rows = await prisma.dispatchOffer.findMany({
    where: { riderId, status: 'OFFERED' },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return rows.map(mapOfferRow);
}

export async function updateRiderLocation(
  riderId: string,
  lat: number,
  lng: number,
  deps: DispatchServiceDeps = {},
  vehicleType?: string,
  extra?: LocationExtra,
): Promise<RiderLocation> {
  // LOCATION_INGESTION.md ingest validation: reject spoofed/anomalous GPS instead
  // of letting a bad fix rank the rider "near". Anomalies are 422s with details
  // for fraud review; the bad point is never stored.
  if (extra?.speed != null && extra.speed > MAX_RIDER_SPEED_KMH) {
    throw new AppError(422, 'SPEED_ANOMALY', 'Reported speed exceeds rider maximum', {
      speedKmh: extra.speed,
      maxKmh: MAX_RIDER_SPEED_KMH,
    });
  }
  const prev = await readRiderLocation(riderId, deps.locationKv);
  if (prev) {
    const dtMs = Date.now() - new Date(prev.updatedAt).getTime();
    // ponytail: one derived-speed check covers the doc's hex-jump class too —
    // >5 res-12 hexes in 5s is a teleport, same as >250 km/h derived.
    if (dtMs >= 500) {
      const derivedKmh = haversineKm(prev, { lat, lng }) / (dtMs / 3_600_000);
      if (derivedKmh > MAX_RIDER_SPEED_KMH) {
        throw new AppError(422, 'HEX_JUMP_ANOMALY', 'Position jump exceeds rider maximum speed', {
          derivedSpeedKmh: Math.round(derivedKmh),
          maxKmh: MAX_RIDER_SPEED_KMH,
        });
      }
    }
  }
  const loc = await saveRiderLocation(riderId, lat, lng, deps.locationKv, vehicleType, extra);
  if (deps.geoIndexKv) {
    try {
      await geoIndexUpsert(loc, deps.geoIndexKv);
    } catch {
      // index is best-effort — per-rider KV still authoritative
    }
  }
  if (deps.h3IndexKv) {
    try {
      await h3IndexUpsert(loc, deps.h3IndexKv);
    } catch {
      // index is best-effort — per-rider KV still authoritative
    }
  }
  // Redpanda integration: the validated fix is now a domain event — fleet ops,
  // analytics replay and map-match daemons consume location.ping (bus is
  // best-effort; the Redis fix stays authoritative).
  if (deps.busEvents) {
    await deps.busEvents.emit('location.ping', loc);
  }
  // Customer tracking seam: the composition root relays the fix to the buyer
  // of the order this rider is working on (and nobody else).
  if (deps.onRiderLocation) {
    try {
      await deps.onRiderLocation(riderId, loc);
    } catch {
      /* tracking relay is best-effort — the fix itself is already stored */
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

/** H3 kRing nearest-rider query (LOCATION_INGESTION.md). */
export async function findNearestRidersH3(
  anchor: { lat: number; lng: number },
  kRing: number,
  deps: DispatchServiceDeps = {},
  limit = 5,
): Promise<RiderLocation[]> {
  if (!deps.h3IndexKv) return [];
  return findNearestRidersH3Impl(anchor, kRing, deps.h3IndexKv, limit);
}

/** True only when a rider has an active assignment at the caller's store. */
export async function riderAssignedToStore(storeId: string, riderId: string): Promise<boolean> {
  const assignment = await prisma.dispatchAssignment.findFirst({
    where: {
      riderId,
      order: { storeId, status: { in: [...ACTIVE_ORDER_STATUSES] } },
    },
    select: { id: true },
  });
  return assignment !== null;
}

/** Locations for pool riders (ops board). */
export async function listPoolLocations(
  deps: DispatchServiceDeps = {},
  opts: {
    /** Store boundary for partner/manager GPS visibility. */
    storeId?: string;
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
  // A global demo/ops rider pool is not a tenant boundary. Store-scoped GPS
  // reads are limited to riders with active assignments at that store.
  const pool = opts.storeId
    ? [...new Set((await prisma.dispatchAssignment.findMany({
        where: {
          riderId: { not: null },
          order: { storeId: opts.storeId, status: { in: [...ACTIVE_ORDER_STATUSES] } },
        },
        select: { riderId: true },
      })).flatMap((row) => row.riderId ? [row.riderId] : []))]
    : resolvePool(deps);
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

export interface RiderLoad {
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
}

/**
 * Active job counts for the configured rider pool (or default).
 * Includes last GPS + distance to store when known (Stage 2 lite).
 */
export async function listRiderLoads(
  deps: DispatchServiceDeps = {},
  opts: {
    /** Store boundary for partner/manager reads; omitted only for ops-wide views. */
    storeId?: string;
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
  // The configured rider pool is global demo/ops configuration, not a tenant
  // boundary. For store-scoped reads, derive riders from active assignments in
  // that store and scope the counts to the same store. The schema has no durable
  // rider-to-store membership relation, so zero-load riders are intentionally
  // omitted until that relationship is modeled.
  const pool = opts.storeId
    ? [...new Set((await prisma.dispatchAssignment.findMany({
        where: {
          riderId: { not: null },
          order: {
            storeId: opts.storeId,
            status: { in: [...ACTIVE_ORDER_STATUSES] },
          },
        },
        select: { riderId: true },
      })).flatMap((row) => row.riderId ? [row.riderId] : []))]
    : resolvePool(deps);
  const loads = await loadCounts(pool, opts.storeId);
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
