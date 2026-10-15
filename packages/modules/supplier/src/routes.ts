/**
 * Supplier HTTP surface (ETERNAL_SPLIT supply, Hyperpure-shaped). Partners
 * raise replenishment requests; stores receive them. Receiving is the only
 * writer of retail stock — the write is injected by the monolith so this
 * module never imports @faltu/modules/inventory.
 */

import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import type { AuthPayload } from '@faltu/utils/auth';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import { randomUUID } from 'node:crypto';
import {
  createReplenishment,
  listReplenishments,
  receiveReplenishment,
  REPLENISHMENT_STATUSES,
} from './service.js';

const SUPPLIER_ROLES = new Set(['partner', 'admin']);

export interface SupplierRouteDeps {
  /** Inventory `restockLines`, injected by the monolith. */
  applyReceipt?: (
    storeId: string,
    lines: { productId: string; quantity: number }[],
  ) => Promise<boolean>;
  /** Mode F predicate — a cuisine store's receipt writes no StockSlot. */
  isMenuStore?: (storeId: string) => Promise<boolean>;
}

export function createSupplierRoutes(deps: SupplierRouteDeps = {}): ReturnType<typeof Router> {
  const supplierRoutes: ReturnType<typeof Router> = Router();

  supplierRoutes.get(
    '/replenishments',
    requireAuth,
    asyncHandler(async (req, res) => {
      const storeId = req.query['storeId'];
      const status = req.query['status'];
      if (status !== undefined && !REPLENISHMENT_STATUSES.includes(String(status).toUpperCase() as never)) {
        throw badRequest(`status must be one of ${REPLENISHMENT_STATUSES.join(', ')}`);
      }
      res.json({
        replenishments: await listReplenishments({
          storeId: storeId ? String(storeId) : undefined,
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
        throw badRequest('Only a partner or admin may raise replenishment requests');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const storeId = String(body['storeId'] ?? '');
      const productId = String(body['productId'] ?? '');
      const quantity = Number(body['quantity']);
      if (!storeId || !productId) throw badRequest('storeId and productId are required');
      res.status(201).json({
        replenishment: await createReplenishment({ storeId, productId, quantity }),
      });
    }),
  );

  supplierRoutes.post(
    '/receipts',
    requireAuth,
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const requestId = String(body['requestId'] ?? '');
      const quantity = Number(body['quantity']);
      const receiptId = body['receiptId'] ? String(body['receiptId']) : randomUUID();
      if (!requestId) throw badRequest('requestId is required');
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
