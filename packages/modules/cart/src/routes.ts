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

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface IdempotencyKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  setNx(key: string, value: string, ttlSec: number): Promise<boolean>;
  del(key: string): Promise<void>;
}

export interface CartRouteDeps extends CartServiceDeps {
  idempotencyKv?: IdempotencyKv;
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
          out.stock = await service.checkCartStock(user.sub, deps);
        }
        res.json(out);
        return;
      }
      res.json(cart);
    }),
  );

  /** Stage 25: AVAILABLE stock vs cart lines (before checkout). Stage 101: ?shortOnly= */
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

  /** Stage 26: reduce cart qtys to AVAILABLE (remove zero-stock lines). */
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
      res.json(await service.replaceCart(user.sub, storeId, items));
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
        let record: any;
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
          if (record.status === 'COMPLETED' && record.result) {
            res.status(200).json(record.result);
            return;
          }
          if (record.status === 'PENDING' && Date.now() - new Date((record as any).createdAt ?? Date.now()).getTime() > 30_000) {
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
            data: { status: 'COMPLETED', result: cart as any },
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
      res.json(await service.removeItem(user.sub, productId));
    }),
  );

  cartRoutes.delete(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await service.clearCart(user.sub));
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

  /**
   * Server-owned preview. The opaque quote is owner-bound, cart-bound and
   * short-lived; it does not reserve stock or mutate the cart.
   */
  cartRoutes.post(
    '/quote',
    requireAuth,
    validate(checkoutQuoteBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const kv = deps.idempotencyKv;
      if (!kv || !deps.quoteOrder) {
        throw conflict('Checkout quotes are not configured', { code: 'CHECKOUT_QUOTE_NOT_CONFIGURED' });
      }
      const body = (req.body ?? {}) as {
        citySlug?: string;
        lat?: number;
        lng?: number;
        tipPaisa?: number;
        promoCode?: string;
      };
      const result = await service.quoteCheckout(user.sub, deps, body);
      const quoteId = randomUUID();
      const expiresAt = new Date(Date.now() + 120_000).toISOString();
      const expectedPricing = {
        subtotalPaisa: result.pricing.subtotalPaisa,
        appliedDeliveryFeePaisa: result.pricing.appliedDeliveryFeePaisa,
        tipPaisa: result.pricing.tipPaisa,
        discountPaisa: result.pricing.discountPaisa,
        totalPaisa: result.totalPaisa,
        items: result.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPricePaisa: item.unitPricePaisa,
          customizations: (item.customizations ?? []).map((customization) => ({
            name: customization.name,
            value: customization.value,
            pricePaisa: customization.pricePaisa ?? 0,
          })),
        })),
      };
      const record = {
        userId: user.sub,
        quoteId,
        expiresAt,
        options: body,
        expectedPricing,
        cart: {
          storeId: result.cart.storeId,
          items: result.cart.items.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            customizations: line.customizations ?? [],
          })),
        },
      };
      await kv.set(`faltu:checkout-quote:${quoteId}`, JSON.stringify(record), 120);
      res.status(201).json({
        quoteId,
        expiresAt,
        totalPaisa: result.totalPaisa,
        items: result.items,
        pricing: result.pricing,
      });
    }),
  );

  cartRoutes.post(
    '/checkout',
    requireAuth,
    validate(checkoutBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = req.body as {
        quoteId: string;
        deliveryNote?: string;
        deliveryNoteCode?: string;
        cookingInstructions?: string;
        noCutlery?: boolean;
        paymentMethod?: 'PREPAID' | 'COD';
      };
      // ponytail: idempotency guard — prevent double-tap creating duplicate orders.
      // Key scope: per-buyer, 30s TTL (long enough for checkout, short enough to free on crash).
      const idemKey = `faltu:idem:cart-checkout:${user.sub}`;
      const kv = deps.idempotencyKv;
      if (kv) {
        const existing = await kv.get(idemKey);
        if (existing && existing !== 'pending') {
          res.status(409).json({
            error: {
              code: 'CHECKOUT_IN_FLIGHT',
              message: 'Checkout already in progress — retry shortly',
              orderId: existing,
            },
          });
          return;
        }
        const claimed = await kv.setNx(idemKey, 'pending', 30);
        if (!claimed) {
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
        if (!kv) {
          throw conflict('Checkout quotes are not configured', { code: 'CHECKOUT_QUOTE_NOT_CONFIGURED' });
        }
        const quoteKey = `faltu:checkout-quote:${body.quoteId}`;
        const quoteUseKey = `faltu:checkout-quote-use:${body.quoteId}`;
        const checkoutIntent = {
          deliveryNote: body.deliveryNote ?? null,
          deliveryNoteCode: body.deliveryNoteCode ?? null,
          cookingInstructions: body.cookingInstructions ?? null,
          noCutlery: body.noCutlery === true,
          paymentMethod: body.paymentMethod ?? 'PREPAID',
        };
        const previousUse = await kv.get(quoteUseKey);
        if (previousUse?.startsWith('completed:')) {
          try {
            const replay = JSON.parse(previousUse.slice('completed:'.length)) as {
              userId: string;
              intent: typeof checkoutIntent;
              result: unknown;
            };
            if (replay.userId !== user.sub) {
              throw forbidden('Checkout quote does not belong to this buyer');
            }
            if (JSON.stringify(replay.intent) !== JSON.stringify(checkoutIntent)) {
              throw conflict('Checkout quote was already used with different checkout details.', {
                code: 'CHECKOUT_QUOTE_USED',
              });
            }
            await kv.del(idemKey);
            res.status(200).json(replay.result);
            return;
          } catch (err) {
            // Preserve explicit auth/intent errors; convert only malformed JSON/record.
            if (err && typeof err === 'object' && 'statusCode' in err) throw err;
            throw conflict('Checkout replay record is invalid. Contact support before retrying payment.', {
              code: 'CHECKOUT_QUOTE_REPLAY_INVALID',
            });
          }
        }
        if (previousUse) {
          throw conflict('Checkout quote is already being used.', { code: 'CHECKOUT_QUOTE_USED' });
        }
        const quoteRaw = await kv.get(quoteKey);
        if (!quoteRaw) {
          throw conflict('Checkout quote expired or was already used. Review the cart again.', {
            code: 'CHECKOUT_QUOTE_EXPIRED',
          });
        }
        let quote: {
          userId: string;
          quoteId: string;
          expiresAt: string;
          options: { citySlug?: string; lat?: number; lng?: number; tipPaisa?: number; promoCode?: string };
          expectedPricing: {
            subtotalPaisa: number;
            appliedDeliveryFeePaisa: number;
            tipPaisa: number;
            discountPaisa: number;
            totalPaisa: number;
            items?: {
              productId: string;
              quantity: number;
              unitPricePaisa: number;
              customizations: { name: string; value: string; pricePaisa: number }[];
            }[];
          };
          cart: { storeId: string; items: { productId: string; quantity: number; customizations: { name: string; value: string; pricePaisa?: number }[] }[] };
        };
        try {
          quote = JSON.parse(quoteRaw) as typeof quote;
        } catch {
          throw conflict('Checkout quote is invalid. Review the cart again.', { code: 'CHECKOUT_QUOTE_INVALID' });
        }
        if (quote.quoteId !== body.quoteId || quote.userId !== user.sub) {
          throw forbidden('Checkout quote does not belong to this buyer');
        }
        if (!Number.isFinite(Date.parse(quote.expiresAt)) || Date.parse(quote.expiresAt) <= Date.now()) {
          throw conflict('Checkout quote expired. Review the cart again.', { code: 'CHECKOUT_QUOTE_EXPIRED' });
        }
        const quoteClaimed = await kv.setNx(quoteUseKey, `pending:${user.sub}`, 120);
        if (!quoteClaimed) {
          throw conflict('Checkout quote is already being used or was used.', { code: 'CHECKOUT_QUOTE_USED' });
        }
        const result = await service.checkout(user.sub, deps, {
          ...quote.options,
          expectedPricing: quote.expectedPricing,
          expectedCart: quote.cart,
          deliveryNote: body.deliveryNote,
          deliveryNoteCode: body.deliveryNoteCode,
          cookingInstructions: body.cookingInstructions,
          noCutlery: body.noCutlery,
          paymentMethod: body.paymentMethod,
        });
        await kv.set(quoteUseKey, `completed:${JSON.stringify({ userId: user.sub, intent: checkoutIntent, result })}`, 120);
        await kv.del(quoteKey);
        // Double-tap only: hold key while pending. On success clear it so a
        // deliberate next checkout is not 409'd for 30s (in-flight losers
        // already got their 409 via setNx miss above).
        if (kv) {
          kv.del(idemKey).catch(() => undefined);
        }
        res.status(201).json(result);
      } catch (err) {
        // On failure, remove key so user can retry (don't block on a failed attempt)
        if (kv) { kv.del(idemKey).catch(() => { /* best-effort */ }); }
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
