import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '@faltu/utils/auth';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest, conflict, forbidden } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import * as service from './service.js';
import { prisma } from '@faltu/db';
import {
  addItemBodySchema,
  setItemQuantityBodySchema,
  setItemQuantitiesBodySchema,
  replaceCartBodySchema,
  reorderBodySchema,
  checkoutBodySchema,
  checkoutQuoteBodySchema,
  deliveryPinBodySchema,
  applyPromoBodySchema,
} from './validators.js';
import type { CartServiceDeps } from './service.js';
import * as pin from './pin.js';
import * as pinBook from './pin-book.js';
import { assertTenderAvailable } from './tender-availability.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface IdempotencyKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  setNx(key: string, value: string, ttlSec: number): Promise<boolean>;
  del(key: string): Promise<void>;
  /** Atomic compare-and-delete; the caller must never unlock another attempt. */
  compareAndDelete?: (key: string, expectedValue: string) => Promise<boolean>;
}

export interface CartRouteDeps extends CartServiceDeps {
  idempotencyKv?: IdempotencyKv;
  /** Explicitly enabled only when an isolated test PSP is configured. Default: no prepaid. */
  prepaidCheckoutEnabled?: boolean;
}

export function createCartRoutes(deps: CartRouteDeps = {}): ReturnType<typeof Router> {
  // Name must stay `cartRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const cartRoutes: ReturnType<typeof Router> = Router();

  cartRoutes.get(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const cart = await service.getCart(user.sub);
      // Stage 102: optional ?includeMeta=true adds lineCount + itemCount
      const rawMeta = String(req.query['includeMeta'] ?? '').toLowerCase();
      const includeMeta =
        rawMeta === 'true' || rawMeta === '1' || rawMeta === 'yes';
      // Stage 125: optional ?includeStock=true embeds stock-check
      const rawStock = String(req.query['includeStock'] ?? '').toLowerCase();
      const includeStock =
        rawStock === 'true' || rawStock === '1' || rawStock === 'yes';
      if (includeMeta || includeStock) {
        const out: Record<string, unknown> = { ...cart };
        if (includeMeta) {
          out.lineCount = cart.items.length;
          out.itemCount = cart.items.reduce((s, i) => s + i.quantity, 0);
        }
        if (includeStock) {
          out.stock = await service.checkCartSnapshot(cart, deps);
        }
        res.json(out);
        return;
      }
      res.json(cart);
    }),
  );

  /** Buyer-specific stock or menu availability, optionally restricted to shortages. */
  cartRoutes.get(
    '/stock-check',
    requireAuth,
    asyncHandler(async (req, res) => {
      // Stock availability is volatile; never let an HTTP cache serve a stale
      // snapshot (which could mask an out-of-stock line).
      res.set('Cache-Control', 'no-store');
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const raw = String(req.query['shortOnly'] ?? '').toLowerCase();
      const shortOnly = raw === 'true' || raw === '1' || raw === 'yes';
      res.json(await service.checkCartStock(user.sub, deps, { shortOnly }));
    }),
  );

  /** Trim grocery lines to buyer-specific limits. */
  cartRoutes.post(
    '/trim-stock',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await service.trimCartToStock(user.sub, deps));
    }),
  );

  /** Stage 27: saved delivery pin for serviceability / checkout. */
  cartRoutes.get(
    '/pin',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const p = await pin.getDeliveryPin(user.sub);
      if (!p) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Delivery pin' } });
        return;
      }
      res.json(p);
    }),
  );

  cartRoutes.put(
    '/pin',
    requireAuth,
    validate(deliveryPinBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = req.body as {
        lat: number;
        lng: number;
        citySlug?: string;
        label?: string;
      };
      res.json(
        await pin.setDeliveryPin(user.sub, {
          lat: body.lat,
          lng: body.lng,
          citySlug: body.citySlug,
          label: body.label,
        }),
      );
    }),
  );

  cartRoutes.delete(
    '/pin',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await pin.clearDeliveryPin(user.sub));
    }),
  );

  /** Stage 54: multi-address pin book (before /:productId style paths). */
  cartRoutes.get(
    '/pins',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      // Stage 106/264: optional ?sort=
      let sort:
        | 'label_asc'
        | 'label_desc'
        | 'updated_desc'
        | 'citySlug_asc'
        | 'citySlug_desc'
        | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'label_asc' &&
          s !== 'label_desc' &&
          s !== 'updated_desc' &&
          s !== 'citySlug_asc' &&
          s !== 'citySlug_desc'
        ) {
          throw badRequest(
            'sort must be label_asc, label_desc, updated_desc, citySlug_asc, or citySlug_desc',
          );
        }
        sort = s;
      }
      // Stage 119: optional ?citySlug=
      const citySlug =
        req.query['citySlug'] !== undefined && req.query['citySlug'] !== ''
          ? String(req.query['citySlug']).slice(0, 48)
          : undefined;
      // Stage 143: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 20) {
          throw badRequest('limit must be an integer 1–20');
        }
        limit = n;
      }
      // Stage 153: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 100) {
          throw badRequest('offset must be an integer 0–100');
        }
        offset = n;
      }
      const labelPrefix =
        req.query['labelPrefix'] !== undefined && req.query['labelPrefix'] !== ''
          ? String(req.query['labelPrefix']).slice(0, 64)
          : undefined;
      const rawLab = String(req.query['hasLabel'] ?? '').toLowerCase();
      let hasLabel: boolean | undefined;
      if (rawLab === 'true' || rawLab === '1' || rawLab === 'yes') hasLabel = true;
      else if (rawLab === 'false' || rawLab === '0' || rawLab === 'no') hasLabel = false;
      const rawCity = String(req.query['hasCitySlug'] ?? '').toLowerCase();
      let hasCitySlug: boolean | undefined;
      if (rawCity === 'true' || rawCity === '1' || rawCity === 'yes') hasCitySlug = true;
      else if (rawCity === 'false' || rawCity === '0' || rawCity === 'no') hasCitySlug = false;
      const citySlugPrefix =
        !citySlug &&
        req.query['citySlugPrefix'] !== undefined &&
        req.query['citySlugPrefix'] !== ''
          ? String(req.query['citySlugPrefix']).slice(0, 48)
          : undefined;
      res.json(
        await pinBook.listAddresses(user.sub, {
          sort,
          citySlug,
          limit,
          offset,
          labelPrefix,
          hasLabel,
          hasCitySlug,
          citySlugPrefix,
        }),
      );
    }),
  );

  cartRoutes.post(
    '/pins',
    requireAuth,
    validate(deliveryPinBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = req.body as {
        lat: number;
        lng: number;
        citySlug?: string;
        label?: string;
      };
      const book = await pinBook.addAddress(user.sub, {
        lat: body.lat,
        lng: body.lng,
        citySlug: body.citySlug,
        label: body.label,
      });
      res.status(201).json(book);
    }),
  );

  /** Stage 68: clear address book (before /:addressId). */
  cartRoutes.delete(
    '/pins',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await pinBook.clearAddresses(user.sub));
    }),
  );

  cartRoutes.delete(
    '/pins/:addressId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const addressId = req.params['addressId'] as string;
      if (!UUID_RE.test(addressId)) throw badRequest('addressId must be a UUID');
      res.json(await pinBook.removeAddress(user.sub, addressId));
    }),
  );

  /** Stage 57: edit saved address fields. */
  cartRoutes.patch(
    '/pins/:addressId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const addressId = req.params['addressId'] as string;
      if (!UUID_RE.test(addressId)) throw badRequest('addressId must be a UUID');
      const body = (req.body ?? {}) as {
        lat?: number;
        lng?: number;
        citySlug?: string | null;
        label?: string | null;
      };
      if (
        body.lat === undefined &&
        body.lng === undefined &&
        body.citySlug === undefined &&
        body.label === undefined
      ) {
        throw badRequest('Provide at least one of lat, lng, citySlug, label');
      }
      res.json(
        await pinBook.updateAddress(user.sub, addressId, {
          lat: body.lat,
          lng: body.lng,
          citySlug: body.citySlug,
          label: body.label,
        }),
      );
    }),
  );

  cartRoutes.post(
    '/pins/:addressId/use',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const addressId = req.params['addressId'] as string;
      if (!UUID_RE.test(addressId)) throw badRequest('addressId must be a UUID');
      res.json(await pinBook.useAddress(user.sub, addressId));
    }),
  );

  cartRoutes.put(
    '/',
    requireAuth,
    validate(replaceCartBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { storeId, items } = req.body as {
        storeId: string;
        items: { productId: string; quantity: number; customizations?: { name: string; value: string; pricePaisa?: number }[] }[];
      };
      res.json(await service.replaceCart(user.sub, storeId, items, deps));
    }),
  );

  cartRoutes.post(
    '/items',
    requireAuth,
    validate(addItemBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { storeId, productId, quantity, customizations } = req.body as {
        storeId: string;
        productId: string;
        quantity: number;
        customizations?: { name: string; value: string; pricePaisa?: number }[];
      };
      const idemKeyRaw =
        (req.headers['idempotency-key'] as string | undefined) ??
        (req.headers['x-idempotency-key'] as string | undefined);
      const payload = { storeId, productId, quantity: quantity ?? 1, customizations };
      if (idemKeyRaw) {
        const payloadHash = JSON.stringify(payload);
        interface CartIdempotencyRow {
          id: string;
          payloadHash: string;
          status: string;
          result: unknown;
          createdAt: Date;
        };
        let record: CartIdempotencyRow | null;
        try {
          record = await prisma.cartIdempotency.create({
            data: { userId: user.sub, key: idemKeyRaw, payloadHash, status: 'PENDING' },
          });
        } catch {
          record = await prisma.cartIdempotency.findUnique({
            where: { userId_key: { userId: user.sub, key: idemKeyRaw } },
          });
          if (!record) throw new Error('idempotency record missing');
          if (record.payloadHash !== payloadHash) {
            throw conflict('Idempotency-Key already used with a different request', {
              code: 'IDEMPOTENCY_CONFLICT',
            });
          }
          if ((record.status === 'COMPLETED' || record.status === 'PENDING') && record.result) {
            res.status(200).json(record.result);
            return;
          }
          if (record.status === 'FAILED') {
            // A failed mutation leaves no durable result; let the buyer retry
            // instead of permanently blocking the key.
            await prisma.cartIdempotency.delete({ where: { id: record.id } }).catch(() => undefined);
            record = await prisma.cartIdempotency.create({
              data: { userId: user.sub, key: idemKeyRaw, payloadHash, status: 'PENDING' },
            });
          } else if (record.status === 'PENDING' && Date.now() - new Date(record.createdAt ?? Date.now()).getTime() > 30_000) {
            await prisma.cartIdempotency.delete({ where: { id: record.id } }).catch(() => undefined);
            record = await prisma.cartIdempotency.create({
              data: { userId: user.sub, key: idemKeyRaw, payloadHash, status: 'PENDING' },
            });
          } else {
            res.status(409).json({
              error: { code: 'IDEMPOTENCY_IN_FLIGHT', message: 'Cart mutation already in progress' },
            });
            return;
          }
        }
        try {
          const cart = await service.addItem(user.sub, storeId, productId, quantity ?? 1, deps, customizations);
          await prisma.cartIdempotency.update({
            where: { id: record.id },
            data: { status: 'COMPLETED', result: cart as never },
          });
          res.status(201).json(cart);
          return;
        } catch (e) {
          await prisma.cartIdempotency.update({
            where: { id: record.id },
            data: { status: 'FAILED' },
          }).catch(() => undefined);
          throw e;
        }
      }

      res
        .status(201)
        .json(await service.addItem(user.sub, storeId, productId, quantity ?? 1, deps, customizations));
    }),
  );

  /**
   * Stage 50: bulk set quantities — register before `/:productId` so path is exact.
   * Body `{ items: [{ productId, quantity }] }`; unknown lines skipped; 0 removes.
   */
  cartRoutes.patch(
    '/items',
    requireAuth,
    validate(setItemQuantitiesBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = req.body as { items: { productId: string; quantity: number }[] };
      res.json(await service.setItemQuantities(user.sub, body.items, deps));
    }),
  );

  /** Stage 22: set absolute quantity (0 = remove). Stage 41: stock cap. */
  cartRoutes.patch(
    '/items/:productId',
    requireAuth,
    validate(setItemQuantityBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const productId = req.params['productId'] as string;
      if (!UUID_RE.test(productId)) throw badRequest('productId must be a UUID');
      const { quantity } = req.body as { quantity: number };
      res.json(await service.setItemQuantity(user.sub, productId, quantity, deps));
    }),
  );

  cartRoutes.delete(
    '/items/:productId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const productId = req.params['productId'] as string;
      res.json(await service.removeItem(user.sub, productId, deps));
    }),
  );

  cartRoutes.delete(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await service.clearCart(user.sub, deps));
    }),
  );

  /** Stage 15: preview promo discount before checkout. */
  cartRoutes.post(
    '/apply-promo',
    requireAuth,
    validate(applyPromoBodySchema),
    asyncHandler(async (req, res) => {
      const { code } = req.body as { code: string };
      if (!deps.resolvePromo) {
        throw badRequest('Promo not configured');
      }
      const resolved = await deps.resolvePromo({ code });
      if (!resolved) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Promo not found or expired' } });
        return;
      }
      res.json({
        code: resolved.code,
        discountPaisa: resolved.discountPaisa,
        discountPercent: resolved.discountPercent ?? 0,
        minSubtotalPaisa: resolved.minSubtotalPaisa,
        freeDelivery: resolved.freeDelivery,
        description: resolved.description,
      });
    }),
  );

  /** Server-authoritative quote preview; read-only, short-lived and buyer-bound. */
  cartRoutes.post(
    '/quote',
    requireAuth,
    validate(checkoutQuoteBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = (req.body ?? {}) as Parameters<typeof service.quoteCheckout>[2];
      assertTenderAvailable(body?.paymentMethod, deps.prepaidCheckoutEnabled === true);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Pragma', 'no-cache');
      res.json(await service.quoteCheckout(user.sub, deps, body));
    }),
  );

  cartRoutes.post(
    '/checkout',
    requireAuth,
    validate(checkoutBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = (req.body ?? {}) as {
        citySlug?: string;
        lat?: number;
        lng?: number;
        tipPaisa?: number;
        promoCode?: string;
        deliveryNote?: string;
        deliveryNoteCode?: string;
        cookingInstructions?: string;
        noCutlery?: boolean;
        trimStock?: boolean;
        paymentMethod?: 'PREPAID' | 'COD';
        quoteId: string;
      };
      assertTenderAvailable(body.paymentMethod, deps.prepaidCheckoutEnabled === true);
      // ponytail: idempotency guard — prevent double-tap creating duplicate orders.
      // Key scope: per-buyer, 30s TTL (long enough for checkout, short enough to free on crash).
      const idemKey = `faltu:idem:cart-checkout:${user.sub}`;
      const useKey = body.quoteId ? `faltu:checkout-quote-use:${body.quoteId}` : null;
      const kv = deps.idempotencyKv;
      const ownIdemMarker = `pending:${randomUUID()}`;
      const ownQuoteMarker = `pending:${user.sub}:${randomUUID()}`;
      let ownsQuoteMarker = false;
      const existingCommittedOrderId = async () => body.quoteId && deps.lookupCommittedCheckoutOrder
        ? deps.lookupCommittedCheckoutOrder(user.sub, body.quoteId)
        : null;
      const respondForExistingOrder = async (): Promise<boolean> => {
        const orderId = await existingCommittedOrderId();
        if (!orderId) return false;
        // Use the standard AppError envelope, matching the service-level
        // cleared-cart recovery contract.
        throw conflict('Checkout was already placed; open the existing order', {
          code: 'CHECKOUT_ALREADY_PLACED',
          orderId,
        });
      };
      // The durable Postgres claim is the authority. Short Redis locks only
      // prevent double-taps; each lock has an owner token for safe release.
      if (kv) {
        if (!kv.compareAndDelete) {
          throw conflict('Atomic checkout lock release is unavailable', {
            code: 'CHECKOUT_COORDINATION_UNAVAILABLE',
          });
        }
        const claimed = await kv.setNx(idemKey, ownIdemMarker, 30);
        if (!claimed) {
          if (await respondForExistingOrder()) return;
          res.status(409).json({
            error: {
              code: 'CHECKOUT_IN_FLIGHT',
              message: 'Checkout already in progress — retry shortly',
            },
          });
          return;
        }
      }
      try {
        // Quote-use markers (PR64 carry-forward): reply-loss retries replay the
        // stored result; concurrent use of the same quoteId is rejected. The
        // durable claim layer inside service.checkout covers the post-commit
        // crash window even once this TTL'd marker is gone.
        const intent = {
          // Include ALL buyer-mutable checkout inputs in the short-lived cache
          // comparison. Durable order/quote hashes remain authoritative.
          citySlug: body.citySlug ?? null,
          lat: body.lat ?? null,
          lng: body.lng ?? null,
          tipPaisa: body.tipPaisa ?? 0,
          promoCode: body.promoCode?.trim().toUpperCase() ?? null,
          deliveryNote: body.deliveryNote ?? null,
          deliveryNoteCode: body.deliveryNoteCode ?? null,
          cookingInstructions: body.cookingInstructions ?? null,
          noCutlery: body.noCutlery === true,
          paymentMethod: body.paymentMethod ?? 'PREPAID',
          trimStock: body.trimStock === true,
        };
        if (kv && useKey) {
          const useRaw = await kv.get(useKey);
          if (useRaw?.startsWith('completed:')) {
            try {
              const replay = JSON.parse(useRaw.slice('completed:'.length)) as {
                userId: string;
                intent: typeof intent;
                result: unknown;
              };
              if (replay.userId !== user.sub) {
                throw forbidden('Checkout quote does not belong to this buyer');
              }
              if (JSON.stringify(replay.intent) !== JSON.stringify(intent)) {
                throw conflict('Checkout quote was already used with different checkout details.', {
                  code: 'CHECKOUT_QUOTE_USED',
                });
              }
              kv.compareAndDelete?.(idemKey, ownIdemMarker).catch(() => undefined);
              res.status(200).json(replay.result);
              return;
            } catch (err) {
              // Preserve explicit auth/intent errors; only malformed JSON/record
              // falls through to the durable claim layer, which is authoritative.
              if (err && typeof err === 'object' && 'statusCode' in err) throw err;
            }
          } else if (useRaw?.startsWith('pending:')) {
            if (await respondForExistingOrder()) return;
            res.status(409).json({
              error: { code: 'CHECKOUT_QUOTE_USED', message: 'Checkout quote is already being used.' },
            });
            return;
          } else {
            const useClaimed = await kv.setNx(useKey, ownQuoteMarker, 120);
            if (!useClaimed) {
              if (await respondForExistingOrder()) return;
              res.status(409).json({
                error: { code: 'CHECKOUT_QUOTE_USED', message: 'Checkout quote is already being used.' },
              });
              return;
            }
            ownsQuoteMarker = true;
          }
        }
        const result = await service.checkout(user.sub, deps, {
          citySlug: body.citySlug,
          lat: body.lat,
          lng: body.lng,
          tipPaisa: body.tipPaisa,
          promoCode: body.promoCode,
          deliveryNote: body.deliveryNote,
          deliveryNoteCode: body.deliveryNoteCode,
          cookingInstructions: body.cookingInstructions,
          noCutlery: body.noCutlery,
          trimStock: body.trimStock,
          paymentMethod: body.paymentMethod,
          quoteId: body.quoteId,
        });
        if (kv && useKey && ownsQuoteMarker) {
          // Cache is supplemental: publish only when this attempt still owns
          // the marker. Never let a slow request overwrite a newer owner.
          // The order is committed. An unavailable marker cannot authorize a
          // cache overwrite and must not hide the successful order response.
          const owned = await kv.get(useKey).catch(() => null);
          if (owned === ownQuoteMarker) {
            kv.set(useKey, `completed:${JSON.stringify({ userId: user.sub, intent, result })}`, 120)
              .catch(() => undefined);
          }
        }
        // Double-tap only: hold key while pending. On success clear it so a
        // deliberate next checkout is not 409'd for 30s (in-flight losers
        // already got their 409 via setNx miss above).
        if (kv) {
          kv.compareAndDelete?.(idemKey, ownIdemMarker).catch(() => undefined);
        }
        res.status(201).json(result);
      } catch (err) {
        // Never delete a different buyer's (or newer retry's) quote marker.
        // On ambiguity the durable claim remains the source of truth.
        if (kv) {
          if (useKey && ownsQuoteMarker) {
            kv.compareAndDelete?.(useKey, ownQuoteMarker).catch(() => undefined);
          }
          kv.compareAndDelete?.(idemKey, ownIdemMarker).catch(() => undefined);
        }
        throw err;
      }
    }),
  );

  /** Roadmap 2.5: AI reorder — best candidate among recent orders (LLM seam, deterministic fallback). */
  cartRoutes.post(
    '/reorder-ai',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const result = await service.reorderBest(user.sub, deps);
      res.status(200).json(result);
    }),
  );

  /** Stage 3 lite: cart ← past order lines (last DELIVERED if orderId omitted). */
  cartRoutes.post(
    '/reorder',
    requireAuth,
    validate(reorderBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = (req.body ?? {}) as { orderId?: string };
      const result = await service.reorderFromOrder(user.sub, body.orderId, deps);
      res.status(200).json(result);
    }),
  );

  return cartRoutes;
}

export const cartRoutes: ReturnType<typeof Router> = createCartRoutes();
