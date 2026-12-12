import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import { asyncHandler, forbidden, conflict, badRequest } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import type { Prisma } from '@faltu/db';
import { prisma } from '@faltu/db';
import * as service from './service.js';
import { getLevelParamsSchema, storeIdParamsSchema, restockBodySchema, linesBodySchema, countBodySchema } from './validators.js';

export async function canManageStore(user: AuthPayload, storeId: string): Promise<boolean> {
  if (user.role === 'admin') return true;
  // Partner ownership is verified against the database, not the (possibly stale
  // or self-asserted) storeId claim, to prevent cross-partner store access.
  if (user.role === 'partner') {
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { partnerId: true } });
    return store?.partnerId === user.sub;
  }
  if (user.role === 'manager' || user.role === 'supplier') {
    // Manager/supplier authority is persisted Staff mapping, not JWT storeId.
    const staff = await prisma.staff.findFirst({
      where: {
        storeId,
        userId: user.sub,
        active: true,
        role: user.role,
        user: { is: { deletedAt: null } },
      },
      select: { id: true },
    });
    return Boolean(staff);
  }
  return false;
}

/**
 * Server-side idempotency for stock mutations (house pattern: optional
 * `Idempotency-Key` header, key held 24h). A client retrying after an ambiguous
 * timeout replays the recorded response instead of double-applying a
 * reservation, restock or count. Nil → legacy passthrough.
 */
export interface InventoryIdempotencyKv {
  get(key: string): Promise<string | null>;
  setNx(key: string, value: string, ttlSec: number): Promise<boolean>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Atomic conditional delete: removes the key only while it still holds `expectedValue`. */
  compareAndDelete(key: string, expectedValue: string): Promise<boolean>;
}

export interface InventoryRouteDeps {
  idempotencyKv?: InventoryIdempotencyKv;
}

/** Same accepted charset/length as `POST /orders` (8–128 of [A-Za-z0-9._:-]). */
const IDEM_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const IDEM_TTL_SEC = 86400;
// A claim lease is deliberately shorter than the recorded-response TTL: a lost
// claim acknowledgement or a crash after the journal commit must expire, not
// block retries for a day.
const IDEM_CLAIM_TTL_SEC = 60;
const IDEM_CLAIM = 'PENDING';

interface IdemRecord { h: string; s: number; b: unknown }

function isPendingClaim(value: string): boolean {
  return value === IDEM_CLAIM || value.startsWith(`${IDEM_CLAIM}:`);
}

/**
 * Idempotency middleware for one stock mutation. Claimed via SETNX before the
 * handler runs; the recorded success response is returned for a same-key
 * replay, a different body is 409 `IDEMPOTENCY_KEY_CONFLICT`, and an unfinished
 * claim (handler error / crash-rollback) releases the key so the client can
 * retry for real.
 */
function idempotent(kv: InventoryIdempotencyKv | undefined, tag: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const raw = req.header('Idempotency-Key') ?? req.header('X-Idempotency-Key');
    if (raw === undefined || raw === '') return next();
    if (!IDEM_KEY_RE.test(raw)) {
      return next(badRequest('Invalid Idempotency-Key (8–128 chars of [A-Za-z0-9._:-])', { code: 'INVALID_IDEMPOTENCY_KEY' }));
    }
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = String(req.params['storeId'] ?? '');
    const productId = String(req.params['productId'] ?? '');
    const hash = createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');
    const key = `faltu:idem:inventory:${tag}:${user?.sub ?? 'anon'}:${storeId}${productId ? `p.${productId}` : ''}:${raw}`;

    // Always engage the durable journal when a valid key is present, even if
    // Redis (the fast cache) is unavailable — the journal is authoritative.
    (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey = key;

    if (!kv || !user?.sub) return next();

    // Record a successful response for later replay. Also used when a retry
    // repairs a stale claim whose durable operation already committed.
    const cacheSuccess = (onJson?: (succeeded: boolean) => void) => {
      const origJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        const succeeded = res.statusCode < 400;
        if (succeeded) {
          void kv.set(key, JSON.stringify({ h: hash, s: res.statusCode, b: body }), IDEM_TTL_SEC).catch(() => undefined);
        }
        onJson?.(succeeded);
        return origJson(body as never);
      }) as typeof res.json;
    };

    void (async () => {
      let existing: string | null;
      try {
        existing = await kv.get(key);
      } catch {
        // Cache unavailable: the authenticated handler and durable stock journal
        // still own the operation. Do not claim or clean up an unknown cache key.
        return next();
      }
      if (existing) {
        // A cached response must never bypass current store authorization.
        if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed for this store');
        let record: IdemRecord | null = null;
        if (!isPendingClaim(existing)) {
          try {
            record = JSON.parse(existing) as IdemRecord;
          } catch {
            record = null;
          }
        }
        if (record?.h) {
          if (record.h === hash) {
            res.status(record.s ?? 200).json(record.b);
          } else {
            next(conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' }));
          }
          return;
        }
        // Pending claim or corrupt record: the claim may outlive a committed
        // write whose response was lost, so the journal decides replay versus a
        // genuine in-flight request. A DB failure propagates to the error path.
        const journal = await prisma.stockOperation.findUnique({
          where: { operationKey: key },
          select: { status: true },
        });
        if (journal?.status === 'committed') {
          // Replay through the authorized handler and repair the 24h cache. The
          // stale claim belongs to the crashed request; overwrite it, don't delete.
          cacheSuccess();
          return next();
        }
        next(conflict('Idempotency-Key already claimed by an in-flight request', { code: 'IDEMPOTENCY_IN_PROGRESS' }));
        return;
      }
      const claimToken = `${IDEM_CLAIM}:${randomUUID()}`;
      let claimed: boolean;
      try {
        claimed = await kv.setNx(key, claimToken, IDEM_CLAIM_TTL_SEC);
      } catch {
        // A transport failure is not a competing claim. Keep the durable key
        // and let the stock transaction resolve any concurrent or committed write.
        return next();
      }
      if (!claimed) {
        if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed for this store');
        next(conflict('Idempotency-Key already claimed', { code: 'IDEMPOTENCY_IN_PROGRESS' }));
        return;
      }
      let stored = false;
      let released = false;
      const finish = (succeeded: boolean) => {
        // Conditional delete: a retry may already own a newer claim.
        if (!claimed || succeeded || released) return;
        released = true;
        void kv.compareAndDelete(key, claimToken).catch(() => undefined);
      };
      cacheSuccess((succeeded) => {
        stored = succeeded;
        finish(stored);
      });
      res.on('close', () => finish(stored));
      next();
    })().catch((e) => next(e));
  };
}

export function createInventoryRoutes(deps: InventoryRouteDeps = {}): Router {
  const idem = (tag: string) => idempotent(deps.idempotencyKv, tag);
  const inventoryRoutes: Router = Router();

  // More specific paths first
  inventoryRoutes.post(
    '/:storeId/:productId/restock',
    requireAuth,
    idem('restock'),
    validate(getLevelParamsSchema, 'params'),
    validate(restockBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      const productId = req.params['productId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to restock this store');
      const { quantity } = req.body as { quantity: number };
      const operationKey = (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey;
      const ok = await service.restock(productId, storeId, quantity, operationKey);
      if (!ok) throw conflict('Restock failed', { code: 'RESTOCK_FAILED', storeId, productId });
      const level = await service.getLevel(storeId, productId);
      res.json(level);
    }),
  );

  inventoryRoutes.post(
    '/:storeId/count',
    requireAuth,
    idem('count'),
    validate(storeIdParamsSchema, 'params'),
    validate(countBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to count this store');
      const { lines, reason } = req.body as {
        lines: { productId: string; countedQty: number }[];
        reason?: string;
      };
      const operationKey = (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey;
      const ok = await service.countLines(
        storeId,
        lines,
        { actorId: user.sub, actorRole: user.role, reason },
        operationKey,
      );
      if (!ok) throw conflict('Count post failed', { code: 'COUNT_FAILED', storeId });
      res.json({ counted: lines.length });
    }),
  );

  inventoryRoutes.get(
    '/:storeId/adjustments',
    requireAuth,
    validate(storeIdParamsSchema, 'params'),
    asyncHandler(async (req, res) => {
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore((req as unknown as Record<string, unknown>).user as AuthPayload, storeId))) throw forbidden('Not allowed for this store');
      const limit = Number(req.query['limit'] ?? 50);
      res.json({ adjustments: await service.listAdjustments(storeId, Number.isFinite(limit) ? limit : 50) });
    }),
  );

  inventoryRoutes.get(
    '/:storeId/summary',
    requireAuth,
    validate(storeIdParamsSchema, 'params'),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed for this store');
      const low = Number(req.query['lowThreshold'] ?? 5);
      const threshold = Number.isInteger(low) && low >= 1 && low <= 1000 ? low : 5;
      const summary = await service.storeInventorySummary(storeId, threshold);
      res.json(summary);
    }),
  );

  inventoryRoutes.get(
    '/:storeId',
    requireAuth,
    validate(storeIdParamsSchema, 'params'),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed for this store');
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 500) {
          throw badRequest('limit must be an integer 1–500');
        }
        limit = n;
      }
      let productIds: string[] | undefined;
      const raw = req.query['productIds'];
      if (raw !== undefined && raw !== '') {
        const arr = Array.isArray(raw) ? raw : String(raw).split(',');
        const ids = [...new Set(arr.map((x) => String(x).trim()).filter((x) => x.length > 0))].slice(0, 100);
        if (ids.length > 0) productIds = ids;
      }
      const levels = await service.listStoreLevels(storeId, { limit, productIds });
      res.json(levels);
    }),
  );


  inventoryRoutes.post(
    '/:storeId/reserve',
    requireAuth,
    idem('reserve'),
    validate(storeIdParamsSchema, 'params'),
    validate(linesBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to reserve stock for this store');
      const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
      const operationKey = (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey;
      const ok = await service.reserveLines(storeId, lines, undefined, operationKey);
      if (!ok) throw conflict('Reserve failed', { code: 'RESERVE_FAILED', storeId });
      res.json({ success: true });
    }),
  );

  inventoryRoutes.post(
    '/:storeId/release',
    requireAuth,
    idem('release'),
    validate(storeIdParamsSchema, 'params'),
    validate(linesBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to release stock for this store');
      const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
      const operationKey = (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey;
      const ok = await service.releaseLines(storeId, lines, undefined, operationKey);
      if (!ok) throw conflict('Release failed', { code: 'RELEASE_FAILED', storeId });
      res.json({ success: true });
    }),
  );

  inventoryRoutes.post(
    '/:storeId/consume',
    requireAuth,
    idem('consume'),
    validate(storeIdParamsSchema, 'params'),
    validate(linesBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to consume stock for this store');
      const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
      const operationKey = (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey;
      const ok = await service.consumeLines(storeId, lines, undefined, operationKey);
      if (!ok) throw conflict('Consume failed', { code: 'CONSUME_FAILED', storeId });
      res.json({ success: true });
    }),
  );

  inventoryRoutes.post(
    '/:storeId/promote',
    requireAuth,
    idem('promote'),
    validate(storeIdParamsSchema, 'params'),
    validate(linesBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to promote stock for this store');
      const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
      // Holds belong to the authenticated staff identity, never a shared bucket.
      const operationKey = (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey;
      const ok = await service.promoteLines(storeId, lines, user.sub, operationKey);
      if (!ok) throw conflict('Promote failed', { code: 'PROMOTE_FAILED', storeId });
      res.json({ success: true });
    }),
  );

  inventoryRoutes.post(
    '/:storeId/soft-reserve',
    requireAuth,
    idem('soft-reserve'),
    validate(storeIdParamsSchema, 'params'),
    validate(linesBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to soft-reserve stock for this store');
      const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
      const operationKey = (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey;
      const ok = await service.softReserveLines(storeId, lines, undefined, user.sub, operationKey);
      if (!ok) throw conflict('Soft reserve failed', { code: 'SOFT_RESERVE_FAILED', storeId });
      res.json({ success: true });
    }),
  );

  inventoryRoutes.post(
    '/:storeId/release-soft',
    requireAuth,
    idem('release-soft'),
    validate(storeIdParamsSchema, 'params'),
    validate(linesBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to release soft hold for this store');
      const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
      const operationKey = (req as unknown as { inventoryOperationKey?: string }).inventoryOperationKey;
      const ok = await service.releaseSoftLines(storeId, lines, user.sub, operationKey);
      if (!ok) throw conflict('Release soft failed', { code: 'RELEASE_SOFT_FAILED', storeId });
      res.json({ success: true });
    }),
  );

  inventoryRoutes.get(
    '/:storeId/reconcile',
    requireAuth,
    validate(storeIdParamsSchema, 'params'),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed to reconcile this store');
      const report = await service.reconcileStore(storeId);
      res.json(report);
    }),
  );

  inventoryRoutes.get(
    '/:storeId/:productId',
    requireAuth,
    validate(getLevelParamsSchema, 'params'),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!(await canManageStore(user, storeId))) throw forbidden('Not allowed for this store');
      const level = await service.getLevel(storeId, req.params['productId'] as string);
      res.json(level);
    }),
  );

  return inventoryRoutes;
}

/** Default instance — no idempotency store; the composition root passes Redis. */
export const inventoryRoutes: Router = createInventoryRoutes();

/** Prisma client type re-exported for webhook/flag-free callers in this module only. */
export type { Prisma };
