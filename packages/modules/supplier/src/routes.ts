/**
 * Supplier HTTP surface (ETERNAL_SPLIT supply, Hyperpure-shaped). Partners
 * raise replenishment requests; stores receive them. Receiving is the only
 * writer of retail stock — the write is injected by the monolith so this
 * module never imports @faltu/modules/inventory.
 */

import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import type { AuthPayload } from '@faltu/utils/auth';
import { asyncHandler, badRequest, forbidden, notFound } from '@faltu/utils/error';
import { randomUUID } from 'node:crypto';
import {
  createReplenishment,
  listReplenishments,
  receiveReplenishment,
  REPLENISHMENT_STATUSES,
} from './service.js';

const SUPPLIER_ROLES = new Set(['partner', 'admin']);
const RECEIPT_ROLES = new Set(['admin', 'partner', 'manager', 'supplier']);

export interface SupplierRouteDeps {
  /** Inventory `restockLines`, injected by the monolith. */
  applyReceipt?: (
    storeId: string,
    lines: { productId: string; quantity: number }[],
    operationKey: string,
  ) => Promise<boolean>;
  /** Current database-backed store ownership/staff authorization. Missing = deny. */
  canManageStore?: (user: AuthPayload, storeId: string) => Promise<boolean>;
  /**
   * Resolve the target store before receiving. Implementations must prefer an
   * existing receipt's request store for idempotent replay, then the requested
   * replenishment's store. Missing = deny.
   */
  resolveReceiptStoreId?: (requestId: string, receiptId: string) => Promise<string | null>;
  /** Mode F predicate — a cuisine store's receipt writes no StockSlot. */
  isMenuStore?: (storeId: string) => Promise<boolean>;
}

export function createSupplierRoutes(deps: SupplierRouteDeps = {}): ReturnType<typeof Router> {
  const supplierRoutes: ReturnType<typeof Router> = Router();

  supplierRoutes.get(
    '/replenishments',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const rawStoreId = req.query['storeId'];
      const storeId = typeof rawStoreId === 'string' && rawStoreId.trim() ? rawStoreId.trim() : undefined;
      if (rawStoreId !== undefined && !storeId) throw badRequest('storeId must be a non-empty string');
      // Admin may inspect the global queue. Everyone else must supply a store
      // and prove current DB-backed ownership or an active staff assignment.
      if (user.role !== 'admin' && !storeId) {
        throw forbidden('A store scope is required to list replenishments');
      }
      if (storeId && (!deps.canManageStore || !(await deps.canManageStore(user, storeId)))) {
        throw forbidden('Not allowed to view replenishments for this store');
      }
      const status = req.query['status'];
      if (status !== undefined && !REPLENISHMENT_STATUSES.includes(String(status).toUpperCase() as never)) {
        throw badRequest(`status must be one of ${REPLENISHMENT_STATUSES.join(', ')}`);
      }
      res.json({
        replenishments: await listReplenishments({
          storeId,
          status: status ? String(status).toUpperCase() : undefined,
        }),
      });
    }),
  );

  supplierRoutes.post(
    '/replenishments',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!SUPPLIER_ROLES.has(user.role)) {
        throw forbidden('Only a partner or admin may raise replenishment requests');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const storeId = String(body['storeId'] ?? '').trim();
      const productId = String(body['productId'] ?? '').trim();
      const quantity = Number(body['quantity']);
      if (!storeId || !productId) throw badRequest('storeId and productId are required');
      if (user.role !== 'admin' && (!deps.canManageStore || !(await deps.canManageStore(user, storeId)))) {
        throw forbidden('Not allowed to raise replenishment for this store');
      }
      res.status(201).json({
        replenishment: await createReplenishment({ storeId, productId, quantity }),
      });
    }),
  );

  supplierRoutes.post(
    '/receipts',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const requestId = String(body['requestId'] ?? '');
      const quantity = Number(body['quantity']);
      const headerKey = req.headers['idempotency-key'];
      const receiptId = (
        typeof body['receiptId'] === 'string'
          ? body['receiptId']
          : typeof headerKey === 'string' ? headerKey : ''
      ).trim();
      if (!requestId) throw badRequest('requestId is required');
      if (!RECEIPT_ROLES.has(user.role)) throw forbidden('This role cannot receive store goods');
      if (!receiptId) throw badRequest('receiptId is required for safe receipt retries');
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(receiptId)) {
        throw badRequest('receiptId or Idempotency-Key must be 8–128 characters using letters, numbers, dot, underscore, colon or hyphen');
      }
      const targetStoreId = await deps.resolveReceiptStoreId?.(requestId, receiptId);
      if (!targetStoreId) throw notFound('Replenishment request');
      if (!deps.canManageStore || !(await deps.canManageStore(user, targetStoreId))) {
        throw forbidden('Not allowed to receive goods for this store');
      }
      res.status(201).json({
        receipt: await receiveReplenishment(
          { requestId, quantity, coldChain: body['coldChain'] === true, receiptId },
          deps,
        ),
      });
    }),
  );

  return supplierRoutes;
}
