import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '@faltu/utils/auth';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest, forbidden, notFound } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import * as service from './service.js';
import {
  assignBodySchema,
  autoAssignBodySchema,
  locationBodySchema,
  locationBatchBodySchema,
  createOffersBodySchema,
  acceptOfferBodySchema,
  availabilityBodySchema,
} from './validators.js';
import type { DispatchServiceDeps } from './service.js';
import { getRiderAvailability, setRiderAvailability, type AvailabilityIntent } from './availability.js';
import { haversineKm } from '@faltu/utils/geo';
import { assertPingAllowed, LOCATION_BATCH_MIN_INTERVAL_SEC } from './location.js';
import { latLngToCell } from 'h3-js';
import {
  findNearestRidersH3WithFallback,
  H3_DISPATCH_RESOLUTION,
  H3_MAX_K_RING,
} from './h3-index.js';
import { AppError } from '@faltu/utils/error';

const DISPATCH_ROLES = new Set(['admin', 'partner', 'manager', 'support']);

export type DispatchRouteDeps = DispatchServiceDeps & {
  /**
   * Resolve the target order's store on the server and confirm the actor's
   * current DB-backed partner ownership or active manager Staff assignment.
   * Missing = deny for partner/manager; admin/support remain global.
   */
  canManageOrderStore?: (user: AuthPayload, orderId: string) => Promise<boolean>;
  /**
   * Batch equivalent used to scope the capped escalation list without one
   * order/store lookup per event. Return only order IDs the actor may manage.
   * Missing = empty list for partner/manager; admin/support remain global.
   */
  canManageOrderStores?: (user: AuthPayload, orderIds: string[]) => Promise<string[]>;
  /** Creates a short-lived masked, rider-initiated call for the currently assigned active delivery. */
  createMaskedContactSession?: (
    riderId: string,
    orderId: string,
  ) => Promise<{ maskedNumber: string; expiresAt: string }>;
};

async function assertTargetOrderStoreAccess(
  user: AuthPayload,
  orderId: string,
  deps: DispatchRouteDeps,
): Promise<void> {
  if (user.role === 'admin' || user.role === 'support') return;
  if (
    (user.role !== 'partner' && user.role !== 'manager') ||
    !deps.canManageOrderStore ||
    !(await deps.canManageOrderStore(user, orderId))
  ) {
    throw forbidden('Not allowed to dispatch an order outside your store');
  }
}

async function assertEscalationStoreAccess(
  user: AuthPayload,
  escalationId: string,
  deps: DispatchRouteDeps,
): Promise<void> {
  if (user.role === 'admin' || user.role === 'support') return;
  const escalation = (await service.listEscalations(deps)).find((item) => item.id === escalationId);
  if (!escalation) throw notFound('Escalation');
  await assertTargetOrderStoreAccess(user, escalation.orderId, deps);
}

function storeScope(user: AuthPayload): string | null {
  if (user.role === 'admin' || user.role === 'support' || user.role === 'rider') return null;
  return user.storeId ?? null;
}

export function createDispatchRoutes(deps: DispatchRouteDeps = {}): ReturnType<typeof Router> {
  // Name must stay `dispatchRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const dispatchRoutes: ReturnType<typeof Router> = Router();

  dispatchRoutes.get(
    '/queue',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role) && user.role !== 'rider') {
        throw forbidden('Dispatch queue not allowed for this role');
      }
      const storeId = storeScope(user);
      if (
        (user.role === 'partner' || user.role === 'manager') &&
        !user.storeId
      ) {
        res.json([]);
        return;
      }
      // Stage 80: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 200) {
          throw badRequest('limit must be an integer 1–200');
        }
        limit = n;
      }
      // Stage 84: optional ?status=PACKED|ASSIGNED
      let status: string | undefined;
      if (req.query['status'] !== undefined && req.query['status'] !== '') {
        status = String(req.query['status']);
        if (status !== 'PACKED' && status !== 'ASSIGNED') {
          throw badRequest('status must be PACKED or ASSIGNED');
        }
      }
      // Stage 248/268
      const statusPrefix =
        !status &&
        req.query['statusPrefix'] !== undefined &&
        req.query['statusPrefix'] !== ''
          ? String(req.query['statusPrefix']).slice(0, 32)
          : undefined;
      const statusSuffix =
        !status &&
        !statusPrefix &&
        req.query['statusSuffix'] !== undefined &&
        req.query['statusSuffix'] !== ''
          ? String(req.query['statusSuffix']).slice(0, 32)
          : undefined;
      // Stage 277
      const excludeStatus =
        req.query['excludeStatus'] !== undefined && req.query['excludeStatus'] !== ''
          ? String(req.query['excludeStatus']).slice(0, 32)
          : undefined;
      // Stage 307
      const excludeStatusPrefix =
        !excludeStatus &&
        req.query['excludeStatusPrefix'] !== undefined &&
        req.query['excludeStatusPrefix'] !== ''
          ? String(req.query['excludeStatusPrefix']).slice(0, 32)
          : undefined;
      // Stage 317
      const excludeStatusSuffix =
        !excludeStatus &&
        !excludeStatusPrefix &&
        req.query['excludeStatusSuffix'] !== undefined &&
        req.query['excludeStatusSuffix'] !== ''
          ? String(req.query['excludeStatusSuffix']).slice(0, 32)
          : undefined;
      // Stage 110: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 147/237: optional ?sort=
      let sort:
        | 'created_asc'
        | 'created_desc'
        | 'total_asc'
        | 'total_desc'
        | 'buyerId_asc'
        | 'buyerId_desc'
        | 'storeId_asc'
        | 'storeId_desc'
        | 'status_asc'
        | 'status_desc'
        | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'created_asc' &&
          s !== 'created_desc' &&
          s !== 'total_asc' &&
          s !== 'total_desc' &&
          s !== 'buyerId_asc' &&
          s !== 'buyerId_desc' &&
          s !== 'storeId_asc' &&
          s !== 'storeId_desc' &&
          s !== 'status_asc' &&
          s !== 'status_desc'
        ) {
          throw badRequest(
            'sort must be created_asc, created_desc, total_asc, total_desc, buyerId_asc, buyerId_desc, storeId_asc, storeId_desc, status_asc, or status_desc',
          );
        }
        sort = s;
      }
      // Stage 177/197: total bounds
      let minTotalPaisa: number | undefined;
      if (req.query['minTotalPaisa'] !== undefined && req.query['minTotalPaisa'] !== '') {
        const n = Number(req.query['minTotalPaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('minTotalPaisa must be a non-negative integer');
        }
        minTotalPaisa = n;
      }
      let maxTotalPaisa: number | undefined;
      if (req.query['maxTotalPaisa'] !== undefined && req.query['maxTotalPaisa'] !== '') {
        const n = Number(req.query['maxTotalPaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('maxTotalPaisa must be a non-negative integer');
        }
        maxTotalPaisa = n;
      }
      // Stage 217/257
      const storeIdPrefix =
        !storeId &&
        req.query['storeIdPrefix'] !== undefined &&
        req.query['storeIdPrefix'] !== ''
          ? String(req.query['storeIdPrefix']).slice(0, 64)
          : undefined;
      // Stage 286
      const storeIdSuffix =
        !storeId &&
        !storeIdPrefix &&
        req.query['storeIdSuffix'] !== undefined &&
        req.query['storeIdSuffix'] !== ''
          ? String(req.query['storeIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 287/297
      const buyerIdPrefix =
        req.query['buyerIdPrefix'] !== undefined && req.query['buyerIdPrefix'] !== ''
          ? String(req.query['buyerIdPrefix']).slice(0, 64)
          : undefined;
      const buyerIdSuffix =
        !buyerIdPrefix &&
        req.query['buyerIdSuffix'] !== undefined &&
        req.query['buyerIdSuffix'] !== ''
          ? String(req.query['buyerIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 337/347
      const excludeBuyerIdPrefix =
        !buyerIdPrefix &&
        !buyerIdSuffix &&
        req.query['excludeBuyerIdPrefix'] !== undefined &&
        req.query['excludeBuyerIdPrefix'] !== ''
          ? String(req.query['excludeBuyerIdPrefix']).slice(0, 64)
          : undefined;
      const excludeBuyerIdSuffix =
        !buyerIdPrefix &&
        !buyerIdSuffix &&
        !excludeBuyerIdPrefix &&
        req.query['excludeBuyerIdSuffix'] !== undefined &&
        req.query['excludeBuyerIdSuffix'] !== ''
          ? String(req.query['excludeBuyerIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 357/367
      const excludeStoreIdPrefix =
        !storeId &&
        !storeIdPrefix &&
        !storeIdSuffix &&
        req.query['excludeStoreIdPrefix'] !== undefined &&
        req.query['excludeStoreIdPrefix'] !== ''
          ? String(req.query['excludeStoreIdPrefix']).slice(0, 64)
          : undefined;
      const excludeStoreIdSuffix =
        !storeId &&
        !storeIdPrefix &&
        !storeIdSuffix &&
        !excludeStoreIdPrefix &&
        req.query['excludeStoreIdSuffix'] !== undefined &&
        req.query['excludeStoreIdSuffix'] !== ''
          ? String(req.query['excludeStoreIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 377/387
      // Stage 522
      const excludeStoreId =
        !storeId &&
        req.query['excludeStoreId'] !== undefined &&
        req.query['excludeStoreId'] !== ''
          ? String(req.query['excludeStoreId']).slice(0, 64)
          : undefined;
      const excludeStoreIdContains =
        !storeId &&
        !excludeStoreId &&
        !storeIdPrefix &&
        !storeIdSuffix &&
        !excludeStoreIdPrefix &&
        !excludeStoreIdSuffix &&
        req.query['excludeStoreIdContains'] !== undefined &&
        req.query['excludeStoreIdContains'] !== ''
          ? String(req.query['excludeStoreIdContains']).slice(0, 64)
          : undefined;
      // Stage 503
      const excludeBuyerId =
        req.query['excludeBuyerId'] !== undefined &&
        req.query['excludeBuyerId'] !== ''
          ? String(req.query['excludeBuyerId']).slice(0, 64)
          : undefined;
      const excludeBuyerIdContains =
        !excludeBuyerId &&
        !buyerIdPrefix &&
        !buyerIdSuffix &&
        !excludeBuyerIdPrefix &&
        !excludeBuyerIdSuffix &&
        req.query['excludeBuyerIdContains'] !== undefined &&
        req.query['excludeBuyerIdContains'] !== ''
          ? String(req.query['excludeBuyerIdContains']).slice(0, 64)
          : undefined;
      // Stage 427
      const excludeStatusContains =
        !excludeStatus &&
        !excludeStatusPrefix &&
        !excludeStatusSuffix &&
        req.query['excludeStatusContains'] !== undefined &&
        req.query['excludeStatusContains'] !== ''
          ? String(req.query['excludeStatusContains']).slice(0, 32)
          : undefined;
      // Stage 437/447
      const buyerIdContains =
        !buyerIdPrefix &&
        !buyerIdSuffix &&
        !excludeBuyerIdPrefix &&
        !excludeBuyerIdSuffix &&
        !excludeBuyerIdContains &&
        req.query['buyerIdContains'] !== undefined &&
        req.query['buyerIdContains'] !== ''
          ? String(req.query['buyerIdContains']).slice(0, 64)
          : undefined;
      const storeIdContains =
        !storeId &&
        !storeIdPrefix &&
        !storeIdSuffix &&
        !excludeStoreIdPrefix &&
        !excludeStoreIdSuffix &&
        !excludeStoreIdContains &&
        req.query['storeIdContains'] !== undefined &&
        req.query['storeIdContains'] !== ''
          ? String(req.query['storeIdContains']).slice(0, 64)
          : undefined;
      // Stage 457
      const statusContains =
        !status &&
        !statusPrefix &&
        !statusSuffix &&
        !excludeStatus &&
        !excludeStatusPrefix &&
        !excludeStatusSuffix &&
        !excludeStatusContains &&
        req.query['statusContains'] !== undefined &&
        req.query['statusContains'] !== ''
          ? String(req.query['statusContains']).slice(0, 32)
          : undefined;
      res.json(
        await service.listQueue(storeId, {
          // W6: a rider sees only their own assignments (the queue is
          // cross-store for admin/support; a rider is not store staff).
          ...(user.role === 'rider' ? { assignedRiderId: user.sub } : {}),
          limit,
          status,
          offset,
          sort,
          minTotalPaisa,
          maxTotalPaisa,
          storeIdPrefix,
          statusSuffix,
          storeIdSuffix,
          statusPrefix,
          excludeStatus,
          excludeStatusPrefix,
          excludeStatusSuffix,
          buyerIdPrefix,
          buyerIdSuffix,
          excludeBuyerIdPrefix,
          excludeBuyerIdSuffix,
          excludeStoreIdPrefix,
          excludeStoreIdSuffix,
          excludeStoreIdContains,
          excludeBuyerId,
          excludeBuyerIdContains,
          excludeStatusContains,
          buyerIdContains,
          storeIdContains,
          statusContains,
        }),
      );
    }),
  );

  /** Rider self-service: active jobs assigned to JWT sub. */
  dispatchRoutes.get(
    '/my-assignments',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider' && user.role !== 'admin' && user.role !== 'support') {
        throw forbidden('Only riders (or admin/support) may list my-assignments');
      }
      // Admin/support without a rider identity see empty; riders always use own sub
      const riderId = user.role === 'rider' ? user.sub : (req.query['riderId'] as string | undefined);
      if (!riderId) {
        res.json([]);
        return;
      }
      // Stage 81: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw badRequest('limit must be an integer 1–100');
        }
        limit = n;
      }
      // Stage 99: optional ?status= among active
      let status: string | undefined;
      if (req.query['status'] !== undefined && req.query['status'] !== '') {
        status = String(req.query['status']);
        if (!['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(status)) {
          throw badRequest('status must be ASSIGNED, PICKED_UP, or IN_TRANSIT');
        }
      }
      // Stage 247
      const statusPrefix =
        !status &&
        req.query['statusPrefix'] !== undefined &&
        req.query['statusPrefix'] !== ''
          ? String(req.query['statusPrefix']).slice(0, 32)
          : undefined;
      // Stage 306
      const statusSuffix =
        !status &&
        !statusPrefix &&
        req.query['statusSuffix'] !== undefined &&
        req.query['statusSuffix'] !== ''
          ? String(req.query['statusSuffix']).slice(0, 32)
          : undefined;
      // Stage 326
      const excludeStatus =
        !status &&
        req.query['excludeStatus'] !== undefined &&
        req.query['excludeStatus'] !== ''
          ? String(req.query['excludeStatus']).slice(0, 32)
          : undefined;
      // Stage 346
      const excludeStatusPrefix =
        !status &&
        !excludeStatus &&
        req.query['excludeStatusPrefix'] !== undefined &&
        req.query['excludeStatusPrefix'] !== ''
          ? String(req.query['excludeStatusPrefix']).slice(0, 32)
          : undefined;
      // Stage 127: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 161/426: optional ?sort=
      let sort: 'created_asc' | 'created_desc' | 'storeId_asc' | 'storeId_desc' | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'created_asc' &&
          s !== 'created_desc' &&
          s !== 'storeId_asc' &&
          s !== 'storeId_desc'
        ) {
          throw badRequest(
            'sort must be created_asc, created_desc, storeId_asc, or storeId_desc',
          );
        }
        sort = s;
      }
      // Stage 198/267: optional storeId / storeIdPrefix
      let storeId: string | undefined;
      if (req.query['storeId'] !== undefined && req.query['storeId'] !== '') {
        storeId = String(req.query['storeId']);
        if (
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            storeId,
          )
        ) {
          throw badRequest('storeId must be a UUID');
        }
      }
      const storeIdPrefix =
        !storeId &&
        req.query['storeIdPrefix'] !== undefined &&
        req.query['storeIdPrefix'] !== ''
          ? String(req.query['storeIdPrefix']).slice(0, 64)
          : undefined;
      // Stage 286
      const storeIdSuffix =
        !storeId &&
        !storeIdPrefix &&
        req.query['storeIdSuffix'] !== undefined &&
        req.query['storeIdSuffix'] !== ''
          ? String(req.query['storeIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 502
      const excludeStoreId =
        !storeId &&
        req.query['excludeStoreId'] !== undefined &&
        req.query['excludeStoreId'] !== ''
          ? String(req.query['excludeStoreId']).slice(0, 64)
          : undefined;
      // Stage 366
      const excludeStoreIdPrefix =
        !storeId &&
        !excludeStoreId &&
        !storeIdPrefix &&
        !storeIdSuffix &&
        req.query['excludeStoreIdPrefix'] !== undefined &&
        req.query['excludeStoreIdPrefix'] !== ''
          ? String(req.query['excludeStoreIdPrefix']).slice(0, 64)
          : undefined;
      // Stage 386
      const excludeStoreIdSuffix =
        !storeId &&
        !storeIdPrefix &&
        !storeIdSuffix &&
        !excludeStoreIdPrefix &&
        req.query['excludeStoreIdSuffix'] !== undefined &&
        req.query['excludeStoreIdSuffix'] !== ''
          ? String(req.query['excludeStoreIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 406
      const excludeStoreIdContains =
        !storeId &&
        !storeIdPrefix &&
        !storeIdSuffix &&
        !excludeStoreIdPrefix &&
        !excludeStoreIdSuffix &&
        req.query['excludeStoreIdContains'] !== undefined &&
        req.query['excludeStoreIdContains'] !== ''
          ? String(req.query['excludeStoreIdContains']).slice(0, 64)
          : undefined;
      // Stage 446
      const storeIdContains =
        !storeId &&
        !storeIdPrefix &&
        !storeIdSuffix &&
        !excludeStoreIdPrefix &&
        !excludeStoreIdSuffix &&
        !excludeStoreIdContains &&
        req.query['storeIdContains'] !== undefined &&
        req.query['storeIdContains'] !== ''
          ? String(req.query['storeIdContains']).slice(0, 64)
          : undefined;
      // Stage 479/480
      const statusContains =
        !status &&
        !statusPrefix &&
        !statusSuffix &&
        req.query['statusContains'] !== undefined &&
        req.query['statusContains'] !== ''
          ? String(req.query['statusContains']).slice(0, 32)
          : undefined;
      const excludeStatusContains =
        !status &&
        !statusContains &&
        !excludeStatus &&
        req.query['excludeStatusContains'] !== undefined &&
        req.query['excludeStatusContains'] !== ''
          ? String(req.query['excludeStatusContains']).slice(0, 32)
          : undefined;
      // Stage 493
      const excludeStatusSuffix =
        !status &&
        !excludeStatus &&
        !excludeStatusPrefix &&
        req.query['excludeStatusSuffix'] !== undefined &&
        req.query['excludeStatusSuffix'] !== ''
          ? String(req.query['excludeStatusSuffix']).slice(0, 32)
          : undefined;
      // Stage 523–526
      const excludeBuyerId =
        req.query['excludeBuyerId'] !== undefined &&
        req.query['excludeBuyerId'] !== ''
          ? String(req.query['excludeBuyerId']).slice(0, 64)
          : undefined;
      const buyerIdPrefix =
        !excludeBuyerId &&
        req.query['buyerIdPrefix'] !== undefined &&
        req.query['buyerIdPrefix'] !== ''
          ? String(req.query['buyerIdPrefix']).slice(0, 64)
          : undefined;
      const buyerIdSuffix =
        !excludeBuyerId &&
        !buyerIdPrefix &&
        req.query['buyerIdSuffix'] !== undefined &&
        req.query['buyerIdSuffix'] !== ''
          ? String(req.query['buyerIdSuffix']).slice(0, 64)
          : undefined;
      const buyerIdContains =
        !excludeBuyerId &&
        !buyerIdPrefix &&
        !buyerIdSuffix &&
        req.query['buyerIdContains'] !== undefined &&
        req.query['buyerIdContains'] !== ''
          ? String(req.query['buyerIdContains']).slice(0, 64)
          : undefined;
      // Stage 218/228
      let minTotalPaisa: number | undefined;
      if (req.query['minTotalPaisa'] !== undefined && req.query['minTotalPaisa'] !== '') {
        const n = Number(req.query['minTotalPaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('minTotalPaisa must be a non-negative integer');
        }
        minTotalPaisa = n;
      }
      let maxTotalPaisa: number | undefined;
      if (req.query['maxTotalPaisa'] !== undefined && req.query['maxTotalPaisa'] !== '') {
        const n = Number(req.query['maxTotalPaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('maxTotalPaisa must be a non-negative integer');
        }
        maxTotalPaisa = n;
      }
      res.json(
        await service.listMyAssignments(riderId, {
          limit,
          status,
          offset,
          sort,
          storeId,
          minTotalPaisa,
          maxTotalPaisa,
          statusPrefix,
          statusSuffix,
          excludeStatus,
          excludeStatusPrefix,
          storeIdPrefix,
          storeIdSuffix,
          excludeStoreId,
          excludeStoreIdPrefix,
          excludeStoreIdSuffix,
          excludeStoreIdContains,
          storeIdContains,
          statusContains,
          excludeStatusContains,
          excludeStatusSuffix,
          excludeBuyerId,
          buyerIdPrefix,
          buyerIdSuffix,
          buyerIdContains,
        }),
      );
    }),
  );

  /** Ops: active load per seed-pool rider (least-load visibility). */
  dispatchRoutes.get(
    '/loads',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may view rider loads');
      }
      // Partner/manager scope is established by the persisted account-status
      // guard; without a store claim, fail closed rather than fall back to the
      // global configured rider pool.
      if ((user.role === 'partner' || user.role === 'manager') && !user.storeId) {
        res.json([]);
        return;
      }
      // Stage 82: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw badRequest('limit must be an integer 1–100');
        }
        limit = n;
      }
      // Stage 100: optional ?minActive=
      let minActive: number | undefined;
      if (req.query['minActive'] !== undefined && req.query['minActive'] !== '') {
        const n = Number(req.query['minActive']);
        if (!Number.isInteger(n) || n < 0 || n > 100) {
          throw badRequest('minActive must be an integer 0–100');
        }
        minActive = n;
      }
      // Stage 118: optional ?maxActive=
      let maxActive: number | undefined;
      if (req.query['maxActive'] !== undefined && req.query['maxActive'] !== '') {
        const n = Number(req.query['maxActive']);
        if (!Number.isInteger(n) || n < 0 || n > 100) {
          throw badRequest('maxActive must be an integer 0–100');
        }
        maxActive = n;
      }
      // Stage 137: optional ?withGps=
      const rawGps = String(req.query['withGps'] ?? '').toLowerCase();
      const withGps = rawGps === 'true' || rawGps === '1' || rawGps === 'yes';
      // Stage 156/227/278: sort
      let sort:
        | 'active_asc'
        | 'active_desc'
        | 'distance_asc'
        | 'distance_desc'
        | 'riderId_asc'
        | 'riderId_desc'
        | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'active_asc' &&
          s !== 'active_desc' &&
          s !== 'distance_asc' &&
          s !== 'distance_desc' &&
          s !== 'riderId_asc' &&
          s !== 'riderId_desc'
        ) {
          throw badRequest(
            'sort must be active_asc, active_desc, distance_asc, distance_desc, riderId_asc, or riderId_desc',
          );
        }
        sort = s;
      }
      // Stage 166 offset
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 238/258
      const riderIdPrefix =
        req.query['riderIdPrefix'] !== undefined && req.query['riderIdPrefix'] !== ''
          ? String(req.query['riderIdPrefix']).slice(0, 64)
          : undefined;
      const riderIdSuffix =
        !riderIdPrefix &&
        req.query['riderIdSuffix'] !== undefined &&
        req.query['riderIdSuffix'] !== ''
          ? String(req.query['riderIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 298
      const riderId =
        !riderIdPrefix &&
        !riderIdSuffix &&
        req.query['riderId'] !== undefined &&
        req.query['riderId'] !== ''
          ? String(req.query['riderId']).slice(0, 64)
          : undefined;
      // Stage 494
      const excludeRiderId =
        !riderId &&
        req.query['excludeRiderId'] !== undefined &&
        req.query['excludeRiderId'] !== ''
          ? String(req.query['excludeRiderId']).slice(0, 64)
          : undefined;
      // Stage 318
      const excludeRiderIdPrefix =
        !riderId &&
        !excludeRiderId &&
        !riderId &&
        req.query['excludeRiderIdPrefix'] !== undefined &&
        req.query['excludeRiderIdPrefix'] !== ''
          ? String(req.query['excludeRiderIdPrefix']).slice(0, 64)
          : undefined;
      // Stage 338
      const excludeRiderIdSuffix =
        !riderId &&
        !excludeRiderIdPrefix &&
        req.query['excludeRiderIdSuffix'] !== undefined &&
        req.query['excludeRiderIdSuffix'] !== ''
          ? String(req.query['excludeRiderIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 358
      const rawZeroA = String(req.query['zeroActive'] ?? '').toLowerCase();
      const zeroActive = rawZeroA === 'true' || rawZeroA === '1' || rawZeroA === 'yes';
      // Stage 378
      const rawHasA = String(req.query['hasActive'] ?? '').toLowerCase();
      const hasActive = rawHasA === 'true' || rawHasA === '1' || rawHasA === 'yes';
      // Stage 398
      const rawWD = String(req.query['withDistance'] ?? '').toLowerCase();
      const withDistance = rawWD === 'true' || rawWD === '1' || rawWD === 'yes';
      // Stage 418
      const rawWoD = String(req.query['withoutDistance'] ?? '').toLowerCase();
      const withoutDistance = rawWoD === 'true' || rawWoD === '1' || rawWoD === 'yes';
      // Stage 438
      const rawZD = String(req.query['zeroDistance'] ?? '').toLowerCase();
      const zeroDistance = rawZD === 'true' || rawZD === '1' || rawZD === 'yes';
      // Stage 458
      let exactActive: number | undefined;
      if (req.query['exactActive'] !== undefined && req.query['exactActive'] !== '') {
        const n = Number(req.query['exactActive']);
        if (!Number.isInteger(n) || n < 0 || n > 100) {
          throw badRequest('exactActive must be an integer 0–100');
        }
        exactActive = n;
      }
      // Stage 469
      let exactDistanceKm: number | undefined;
      if (req.query['exactDistanceKm'] !== undefined && req.query['exactDistanceKm'] !== '') {
        const n = Number(req.query['exactDistanceKm']);
        if (!Number.isFinite(n) || n < 0) {
          throw badRequest('exactDistanceKm must be a non-negative number');
        }
        exactDistanceKm = n;
      }
      res.json(
        await service.listRiderLoads(deps, {
          storeId: storeScope(user) ?? undefined,
          limit,
          minActive,
          maxActive,
          withGps,
          sort,
          offset,
          riderIdPrefix,
          riderIdSuffix,
          riderId,
          excludeRiderId,
          excludeRiderIdPrefix,
          excludeRiderIdSuffix,
          zeroActive,
          hasActive,
          withDistance,
          withoutDistance,
          zeroDistance,
          exactActive,
          exactDistanceKm,
        }),
      );
    }),
  );

  /** Rider GPS ping (self only). */
  dispatchRoutes.post(
    '/location',
    requireAuth,
    validate(locationBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') {
        throw forbidden('Only riders may update location');
      }
      // LOCATION_INGESTION.md: 1 ping / 5s per rider, burst 1 → 429 RATE_LIMITED.
      if (deps.locationKv) {
        await assertPingAllowed(deps.locationKv, user.sub);
      }
      const { lat, lng, at, vehicleType, speed, heading, accuracy, batteryLevel } = req.body as {
        lat: number;
        lng: number;
        at?: string;
        vehicleType?: string;
        speed?: number;
        heading?: number;
        accuracy?: number;
        batteryLevel?: number;
      };
      // ponytail: no batch endpoint (YAGNI — nothing consumes history yet);
      // the guard is the honest part. Old sample (>30s) or future (>5s skew)
      // would rank a rider "near" they no longer are, or leak a replayed ping.
      if (at !== undefined) {
        const ageMs = Date.now() - new Date(at).getTime();
        if (ageMs > 30_000 || ageMs < -5_000) {
          throw badRequest('at must be within 30s of now');
        }
      }
      const loc = await service.updateRiderLocation(user.sub, lat, lng, deps, vehicleType, {
        speed,
        heading,
        accuracy,
        batteryLevel,
      });
      res.status(200).json(loc);
    }),
  );

  /** Batch location ingest (LOCATION_INGESTION.md B1.1) — rider self only. */
  dispatchRoutes.post(
    '/location/batch',
    requireAuth,
    validate(locationBatchBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') {
        throw forbidden('Only riders may update location');
      }
      const { locations } = req.body as { locations: {
        lat: number;
        lng: number;
        at?: string;
        vehicleType?: string;
        speed?: number;
        heading?: number;
        accuracy?: number;
        batteryLevel?: number;
      }[] };
      // Rate limit: LOCATION_INGESTION.md — 1 batch per 10s per rider
      if (deps.locationKv) {
        await assertPingAllowed(deps.locationKv, user.sub, LOCATION_BATCH_MIN_INTERVAL_SEC);
      }
      const results = [];
      for (const p of locations) {
        // Validate timestamp staleness/future per ping
        if (p.at !== undefined) {
          const ageMs = Date.now() - new Date(p.at).getTime();
          if (ageMs > 30_000 || ageMs < -5_000) {
            results.push({ lat: p.lat, lng: p.lng, error: 'stale_or_future_timestamp' });
            continue;
          }
        }
        const loc = await service.updateRiderLocation(user.sub, p.lat, p.lng, deps, p.vehicleType, {
          speed: p.speed,
          heading: p.heading,
          accuracy: p.accuracy,
          batteryLevel: p.batteryLevel,
        });
        results.push(loc);
      }
      res.status(200).json({ results });
    }),
  );

  /** Read one rider location (self, or ops). */
  dispatchRoutes.get(
    '/location/:riderId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const riderId = req.params['riderId'] as string;
      if (user.role === 'buyer') {
        const ok = await service.riderAssignedToBuyer(user.sub, riderId);
        if (!ok) throw forbidden('Not allowed');
      } else if (user.role === 'rider' && user.sub !== riderId) {
        throw forbidden('Riders may only read own location');
      } else if (user.role !== 'rider' && !DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Not allowed');
      }
      if (
        (user.role === 'partner' || user.role === 'manager') &&
        (!user.storeId || !(await service.riderAssignedToStore(user.storeId, riderId)))
      ) {
        throw notFound('Location');
      }
      const loc = await service.getRiderLocation(riderId, deps);
      if (!loc) throw notFound('Location');
      res.json(loc);
    }),
  );

  /** Pool rider locations (ops). */
  dispatchRoutes.get(
    '/locations',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role) && user.role !== 'rider') {
        throw forbidden('Not allowed');
      }
      // Stage 91: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw badRequest('limit must be an integer 1–100');
        }
        limit = n;
      }
      // Stage 121: optional ?withGps=true
      const rawGps = String(req.query['withGps'] ?? '').toLowerCase();
      const withGps = rawGps === 'true' || rawGps === '1' || rawGps === 'yes';
      // Stage 359
      const rawNoGps = String(req.query['withoutGps'] ?? '').toLowerCase();
      const withoutGps = rawNoGps === 'true' || rawNoGps === '1' || rawNoGps === 'yes';
      // Rider: only self if present
      if (user.role === 'rider') {
        const loc = await service.getRiderLocation(user.sub, deps);
        res.json(loc ? [loc] : []);
        return;
      }
      // Never fall back to the global rider pool for a store role with no
      // trusted store scope. Global GPS visibility is reserved for admin/support.
      if ((user.role === 'partner' || user.role === 'manager') && !user.storeId) {
        res.json([]);
        return;
      }
      // Stage 157: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 178/219: optional ?sort=
      let sort: 'updated_asc' | 'updated_desc' | 'riderId_asc' | 'riderId_desc' | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'updated_asc' &&
          s !== 'updated_desc' &&
          s !== 'riderId_asc' &&
          s !== 'riderId_desc'
        ) {
          throw badRequest(
            'sort must be updated_asc, updated_desc, riderId_asc, or riderId_desc',
          );
        }
        sort = s;
      }
      // Stage 199/279
      const riderId =
        req.query['riderId'] !== undefined && req.query['riderId'] !== ''
          ? String(req.query['riderId']).slice(0, 64)
          : undefined;
      const riderIdPrefix =
        !riderId &&
        req.query['riderIdPrefix'] !== undefined &&
        req.query['riderIdPrefix'] !== ''
          ? String(req.query['riderIdPrefix']).slice(0, 64)
          : undefined;
      // Stage 299
      const riderIdSuffix =
        !riderId &&
        !riderIdPrefix &&
        req.query['riderIdSuffix'] !== undefined &&
        req.query['riderIdSuffix'] !== ''
          ? String(req.query['riderIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 319
      const excludeRiderId =
        !riderId &&
        req.query['excludeRiderId'] !== undefined &&
        req.query['excludeRiderId'] !== ''
          ? String(req.query['excludeRiderId']).slice(0, 64)
          : undefined;
      // Stage 339
      const excludeRiderIdSuffix =
        !riderId &&
        !excludeRiderId &&
        req.query['excludeRiderIdSuffix'] !== undefined &&
        req.query['excludeRiderIdSuffix'] !== ''
          ? String(req.query['excludeRiderIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 379
      const excludeRiderIdContains =
        !riderId &&
        !excludeRiderId &&
        !excludeRiderIdSuffix &&
        req.query['excludeRiderIdContains'] !== undefined &&
        req.query['excludeRiderIdContains'] !== ''
          ? String(req.query['excludeRiderIdContains']).slice(0, 64)
          : undefined;
      // Stage 399
      const riderIdContains =
        !riderId &&
        !excludeRiderId &&
        !excludeRiderIdSuffix &&
        !excludeRiderIdContains &&
        req.query['riderIdContains'] !== undefined &&
        req.query['riderIdContains'] !== ''
          ? String(req.query['riderIdContains']).slice(0, 64)
          : undefined;
      // Stage 419
      const rawUpd = String(req.query['hasUpdatedAt'] ?? '').toLowerCase();
      const hasUpdatedAt = rawUpd === 'true' || rawUpd === '1' || rawUpd === 'yes';
      // Stage 439
      const rawNoUpd = String(req.query['withoutUpdatedAt'] ?? '').toLowerCase();
      const withoutUpdatedAt = rawNoUpd === 'true' || rawNoUpd === '1' || rawNoUpd === 'yes';
      // Stage 459
      const excludeRiderIdPrefix =
        !riderId &&
        !riderIdPrefix &&
        req.query['excludeRiderIdPrefix'] !== undefined &&
        req.query['excludeRiderIdPrefix'] !== ''
          ? String(req.query['excludeRiderIdPrefix']).slice(0, 64)
          : undefined;
      // Stage 239/259
      let updatedSince: string | undefined;
      if (req.query['updatedSince'] !== undefined && req.query['updatedSince'] !== '') {
        const d = new Date(String(req.query['updatedSince']));
        if (Number.isNaN(d.getTime())) throw badRequest('updatedSince must be a valid ISO date-time');
        updatedSince = d.toISOString();
      }
      let updatedUntil: string | undefined;
      if (req.query['updatedUntil'] !== undefined && req.query['updatedUntil'] !== '') {
        const d = new Date(String(req.query['updatedUntil']));
        if (Number.isNaN(d.getTime())) throw badRequest('updatedUntil must be a valid ISO date-time');
        updatedUntil = d.toISOString();
      }
      res.json(
        await service.listPoolLocations(deps, {
          storeId: storeScope(user) ?? undefined,
          limit,
          withGps,
          withoutGps,
          offset,
          sort,
          riderIdPrefix,
          riderIdSuffix,
          excludeRiderId,
          excludeRiderIdSuffix,
          excludeRiderIdContains,
          riderIdContains,
          hasUpdatedAt,
          withoutUpdatedAt,
          excludeRiderIdPrefix,
          updatedSince,
          updatedUntil,
          riderId,
        }),
      );
    }),
  );

  dispatchRoutes.get(
    '/assignments/:orderId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role) && user.role !== 'rider' && user.role !== 'buyer') {
        throw forbidden('Not allowed');
      }
      const orderId = req.params['orderId'] as string;
      if (!(await service.canViewAssignment(orderId, user))) throw notFound('Assignment');
      const a = await service.getAssignment(orderId);
      if (!a) throw notFound('Assignment');
      res.json(a);
    }),
  );

  dispatchRoutes.post(
    '/assign',
    requireAuth,
    validate(assignBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may assign');
      }
      const { orderId, riderId } = req.body as { orderId: string; riderId?: string };
      await assertTargetOrderStoreAccess(user, orderId, deps);
      const assignment = await service.assignOrder(orderId, riderId, user.sub, deps);
      res.status(201).json(assignment);
    }),
  );

  /** Assign all PACKED orders in scope to default/seed rider (FIFO, no scoring). */
  dispatchRoutes.post(
    '/auto-assign',
    requireAuth,
    validate(autoAssignBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may auto-assign');
      }
      const body = (req.body ?? {}) as { riderId?: string };
      const storeId = storeScope(user);
      if ((user.role === 'partner' || user.role === 'manager') && !user.storeId) {
        res.json([]);
        return;
      }
      // Admin may still scope via JWT store if present; otherwise all stores
      const assigned = await service.autoAssignPacked(storeId, user.sub, deps, body.riderId);
      res.status(201).json({ count: assigned.length, assignments: assigned });
    }),
  );

  /** Create offers for a PACKED order to the best rider candidates (ops). */
  dispatchRoutes.post(
    '/offers',
    requireAuth,
    validate(createOffersBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may create offers');
      }
      const body = req.body as { orderId: string; riderId?: string };
      await assertTargetOrderStoreAccess(user, body.orderId, deps);
      const offers = await service.createOffers(body.orderId, undefined, deps, body.riderId);
      res.status(201).json({ count: offers.length, offers });
    }),
  );

  /** Batch collector (DELIVERY_MATCHING.md 500ms peak window) — ops surface. */
  dispatchRoutes.get(
    '/batch/status',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      res.json(await service.batchCollectorStatus(deps));
    }),
  );

  dispatchRoutes.post(
    '/batch/flush',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      const out = await service.flushBatchAssignments(deps);
      res.json({ ...out, pending: 0 });
    }),
  );

  dispatchRoutes.patch(
    '/batch/peak',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = req.body as { peak?: unknown } | null;
      if (!body || typeof body['peak'] !== 'boolean') {
        throw badRequest('peak must be boolean');
      }
      service.setBatchPeakOverride(deps, body['peak']);
      res.json(await service.batchCollectorStatus(deps));
    }),
  );

  /** Rider: completed/failed/returned deliveries (history). */
  dispatchRoutes.get(
    '/my-history',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') {
        throw forbidden('Only riders may view my-history');
      }
      const raw = req.query['limit'];
      const limit = raw === undefined || raw === '' ? undefined : Number(raw);
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100)) {
        throw badRequest('limit must be an integer 1–100');
      }
      const history = await service.listMyHistory(
        user.sub,
        limit === undefined ? {} : { limit },
      );
      res.json(history);
    }),
  );

  /** Rider: list my open offers (poll-friendly; lazy expiry sweeps stale). */
  dispatchRoutes.get(
    '/my-offers',    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') {
        throw forbidden('Only riders may view my-offers');
      }
      const offers = await service.listMyOffers(user.sub);
      res.json(offers);
    }),
  );

  /** Rider: accept an open offer (first acceptance wins, others withdrawn). */
  dispatchRoutes.post(
    '/offers/:orderId/accept',
    requireAuth,
    validate(acceptOfferBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') {
        throw forbidden('Only riders may accept offers');
      }
      const orderId = req.params['orderId'] as string;
      const offer = await service.acceptOffer(orderId, user.sub, user.sub, deps);
      res.status(200).json(offer);
    }),
  );

  /** Rider: decline an open offer (own offer closes; rivals stay open). */
  dispatchRoutes.post(
    '/offers/:orderId/decline',
    requireAuth,
    validate(acceptOfferBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') {
        throw forbidden('Only riders may decline offers');
      }
      const orderId = req.params['orderId'] as string;
      const offer = await service.declineOffer(orderId, user.sub, user.sub, deps);
      res.status(200).json(offer);
    }),
  );

  /** Ops: current surge multiplier with demand/supply breakdown (DYNAMIC_PRICING.md). */
  dispatchRoutes.get(
    '/surge',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may view surge');
      }
      res.json(await service.currentSurgeStatus(deps));
    }),
  );

  /** Ops: per-zone surge rows (SurgeEvent — CONTEXT.md: Dispatch owns zone detection). */
  dispatchRoutes.get(
    '/surge/zones',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may view surge');
      }
      res.json(await service.zoneSurgeStatus(deps));
    }),
  );

  /** Ops: advisory rider pre-positioning suggestions (AI plan B.3). */
  dispatchRoutes.get(
    '/reposition-suggestions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may view reposition suggestions');
      }
      let minDemandMultiplier: number | undefined;
      if (req.query['minDemandMultiplier'] !== undefined && req.query['minDemandMultiplier'] !== '') {
        const n = Number(req.query['minDemandMultiplier']);
        if (!Number.isFinite(n) || n < 1) {
          throw badRequest('minDemandMultiplier must be a number >= 1');
        }
        minDemandMultiplier = n;
      }
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw badRequest('limit must be an integer 1–100');
        }
        limit = n;
      }
      res.json(await service.suggestRepositioning(deps, { minDemandMultiplier, limit }));
    }),
  );

  dispatchRoutes.get(
    '/escalations',
    /** Ops: capped list of NO_GOOD_MATCH escalation events (newest first). */
    requireAuth,
    asyncHandler(async (req, res) => {
      // DELIVERY_MATCHING.md: ops visibility into NO_GOOD_MATCH escalations.
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may view escalations');
      }
      const allEscalations = await service.listEscalations(deps);
      if (user.role === 'admin' || user.role === 'support') {
        res.json({ escalations: allEscalations });
        return;
      }
      if (!deps.canManageOrderStores || allEscalations.length === 0) {
        res.json({ escalations: [] });
        return;
      }
      const allowedOrderIds = new Set(
        await deps.canManageOrderStores(user, [...new Set(allEscalations.map((item) => item.orderId))]),
      );
      res.json({
        escalations: allEscalations.filter((item) => allowedOrderIds.has(item.orderId)),
      });
    }),
  );

  dispatchRoutes.post(
    '/escalations/:id/resolve',
    /** Ops: mark an escalation handled. Idempotent. */
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may resolve escalations');
      }
      const id = req.params['id'] as string;
      await assertEscalationStoreAccess(user, id, deps);
      const note =
        typeof req.body?.note === 'string' && req.body.note.trim() !== ''
          ? req.body.note.trim().slice(0, 500)
          : undefined;
      res.json({ escalation: await service.resolveEscalation(deps, id, user.sub, note) });
    }),
  );

  dispatchRoutes.post(
    '/escalations/:id/reassign',
    /** Ops: force-assign the escalated order to a rider, closes the escalation. */
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Only partner/manager/admin/support may reassign escalations');
      }
      const id = req.params['id'] as string;
      await assertEscalationStoreAccess(user, id, deps);
      const riderId = typeof req.body?.riderId === 'string' ? req.body.riderId.trim() : '';
      if (!riderId) {
        throw badRequest('riderId required');
      }
      const note =
        typeof req.body?.note === 'string' && req.body.note.trim() !== ''
          ? req.body.note.trim().slice(0, 500)
          : undefined;
      res.status(201).json(await service.reassignEscalation(deps, id, riderId, user.sub, note));
    }),
  );

  dispatchRoutes.get(
    '/nearest',
    requireAuth,
    asyncHandler(async (req, res) => {
      // LOCATION_INGESTION.md: H3 kRing nearest-rider query (res 9) with widening + haversine fallback (B2.2).
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider' && !DISPATCH_ROLES.has(user.role)) {
        throw forbidden('Not allowed');
      }
      if (!deps.h3IndexKv) {
        throw notFound('H3 index not configured');
      }
      const lat = Number(req.query['lat']);
      const lng = Number(req.query['lng']);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw new AppError(422, 'OUT_OF_BOUNDS', 'lat/lng out of bounds', { lat, lng });
      }
      const kRing = req.query['k_ring'] === undefined || req.query['k_ring'] === ''
        ? 2
        : Number(req.query['k_ring']);
      if (!Number.isInteger(kRing) || kRing < 0 || kRing > H3_MAX_K_RING) {
        throw badRequest(`k_ring must be an integer 0–${H3_MAX_K_RING}`);
      }
      let limit = 5;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 20) {
          throw badRequest('limit must be an integer 1–20');
        }
        limit = n;
      }
      // B2.2: widening kRing + haversine fallback — never 500 on empty geo
      const riders = await findNearestRidersH3WithFallback({ lat, lng }, deps.h3IndexKv, deps, {
        initialKRing: kRing,
        limit,
      });
      res.json({
        riders: riders.map((r) => ({
          riderId: r.riderId,
          lat: r.lat,
          lng: r.lng,
          h3Index: latLngToCell(r.lat, r.lng, H3_DISPATCH_RESOLUTION),
          distanceKm: Math.round(haversineKm({ lat, lng }, r) * 1000) / 1000,
          lastPingAgeSec: Math.round((Date.now() - new Date(r.updatedAt).getTime()) / 1000),
        })),
      });
    }),
  );

  /** Rider: read my availability (online/offline gate for dispatch). */
  dispatchRoutes.get(
    '/availability',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') {
        throw forbidden('Only riders may view availability');
      }
      if (!deps.availabilityKv) {
        throw new AppError(503, 'UNAVAILABLE', 'Availability store not configured');
      }
      const rec = await getRiderAvailability(deps.availabilityKv, user.sub);
      res.json({
        riderId: user.sub,
        online: rec?.online === true,
        updatedAt: rec?.updatedAt ?? null,
      });
    }),
  );

  /** Rider: set my availability. Offline riders are excluded from offers. */
  dispatchRoutes.post(
    '/availability',
    requireAuth,
    validate(availabilityBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') {
        throw forbidden('Only riders may set availability');
      }
      if (!deps.availabilityKv) {
        throw new AppError(503, 'UNAVAILABLE', 'Availability store not configured');
      }
      const { online, heartbeat, intent } = req.body as {
        online: boolean;
        heartbeat?: boolean;
        intent?: AvailabilityIntent;
      };
      // Clients that predate `intent` send a bare {online:true} for BOTH the
      // rider toggle and the 60s keepalive, so they cannot be allowed to flip
      // offline presence back on. They may keep renewing a live record and may
      // always go offline; going online requires an upgraded client.
      const legacy = online && !intent && heartbeat !== true;
      let resolved: AvailabilityIntent = intent ?? (heartbeat === true ? 'heartbeat' : 'explicit');
      if (legacy) {
        const current = await getRiderAvailability(deps.availabilityKv, user.sub);
        if (current?.online !== true) {
          throw new AppError(
            409,
            'CLIENT_UPGRADE_REQUIRED',
            'Update the rider app to go online again',
          );
        }
        resolved = 'heartbeat';
      }
      if (!online) resolved = 'explicit';
      const rec = await setRiderAvailability(deps.availabilityKv, user.sub, online, {
        intent: resolved,
        ...(user.sessionId ? { fence: user.sessionId } : {}),
      });
      // A racing explicit offline may win between the read and the renewal.
      // Never answer 200/online to a legacy client that is now offline.
      if (legacy && rec.online !== true) {
        throw new AppError(
          409,
          'CLIENT_UPGRADE_REQUIRED',
          'Update the rider app to go online again',
        );
      }
      res.status(200).json(rec);
    }),
  );

  /** Rider: discover whether the server has a fully approved masked-call provider configured. */
  dispatchRoutes.get(
    '/contact-capability',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') throw forbidden('Only riders may view contact capability');
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ enabled: typeof deps.createMaskedContactSession === 'function' });
    }),
  );

  /**
   * Rider: create a short-lived, one-way masked call for the active order.
   * The server resolves both real numbers from the order and assigned rider;
   * neither number is accepted from or returned to the client.
   */
  dispatchRoutes.post(
    '/orders/:orderId/contact-session',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'rider') throw forbidden('Only riders may contact a customer');
      if (!deps.createMaskedContactSession) {
        throw new AppError(503, 'UNAVAILABLE', 'Masked customer calling is not enabled');
      }
      const orderId = req.params['orderId'] as string;
      if (!z.string().uuid().safeParse(orderId).success) {
        throw notFound('Active delivery assignment');
      }
      const session = await deps.createMaskedContactSession(user.sub, orderId);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(session);
    }),
  );

  return dispatchRoutes;
}

export const dispatchRoutes: ReturnType<typeof Router> = createDispatchRoutes();
