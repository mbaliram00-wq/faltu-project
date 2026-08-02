import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import * as service from './service.js';
import {
  addItemBodySchema,
  setItemQuantityBodySchema,
  setItemQuantitiesBodySchema,
  replaceCartBodySchema,
  reorderBodySchema,
  checkoutBodySchema,
  deliveryPinBodySchema,
} from './validators.js';
import type { CartServiceDeps } from './service.js';
import * as pin from './pin.js';
import * as pinBook from './pin-book.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CartRouteDeps = CartServiceDeps;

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
      // Stage 163/224: labelPrefix / labelSuffix
      const labelPrefix =
        req.query['labelPrefix'] !== undefined && req.query['labelPrefix'] !== ''
          ? String(req.query['labelPrefix']).slice(0, 64)
          : undefined;
      const labelSuffix =
        req.query['labelSuffix'] !== undefined && req.query['labelSuffix'] !== ''
          ? String(req.query['labelSuffix']).slice(0, 64)
          : undefined;
      // Stage 183/283
      const rawLab = String(req.query['hasLabel'] ?? '').toLowerCase();
      let hasLabel: boolean | undefined;
      if (rawLab === 'true' || rawLab === '1' || rawLab === 'yes') hasLabel = true;
      else if (rawLab === 'false' || rawLab === '0' || rawLab === 'no') hasLabel = false;
      const rawCity = String(req.query['hasCitySlug'] ?? '').toLowerCase();
      let hasCitySlug: boolean | undefined;
      if (rawCity === 'true' || rawCity === '1' || rawCity === 'yes') hasCitySlug = true;
      else if (rawCity === 'false' || rawCity === '0' || rawCity === 'no') hasCitySlug = false;
      // Stage 204/244
      const citySlugPrefix =
        !citySlug &&
        req.query['citySlugPrefix'] !== undefined &&
        req.query['citySlugPrefix'] !== ''
          ? String(req.query['citySlugPrefix']).slice(0, 48)
          : undefined;
      const citySlugSuffix =
        !citySlug &&
        !citySlugPrefix &&
        req.query['citySlugSuffix'] !== undefined &&
        req.query['citySlugSuffix'] !== ''
          ? String(req.query['citySlugSuffix']).slice(0, 48)
          : undefined;
      // Stage 303
      const excludeCitySlug =
        !citySlug &&
        req.query['excludeCitySlug'] !== undefined &&
        req.query['excludeCitySlug'] !== ''
          ? String(req.query['excludeCitySlug']).slice(0, 48)
          : undefined;
      // Stage 363
      const excludeCitySlugPrefix =
        !citySlug &&
        !excludeCitySlug &&
        !citySlugPrefix &&
        req.query['excludeCitySlugPrefix'] !== undefined &&
        req.query['excludeCitySlugPrefix'] !== ''
          ? String(req.query['excludeCitySlugPrefix']).slice(0, 48)
          : undefined;
      // Stage 383
      const excludeCitySlugSuffix =
        !citySlug &&
        !excludeCitySlug &&
        !citySlugPrefix &&
        !citySlugSuffix &&
        !excludeCitySlugPrefix &&
        req.query['excludeCitySlugSuffix'] !== undefined &&
        req.query['excludeCitySlugSuffix'] !== ''
          ? String(req.query['excludeCitySlugSuffix']).slice(0, 48)
          : undefined;
      // Stage 323
      const excludeLabelPrefix =
        !labelPrefix &&
        req.query['excludeLabelPrefix'] !== undefined &&
        req.query['excludeLabelPrefix'] !== ''
          ? String(req.query['excludeLabelPrefix']).slice(0, 64)
          : undefined;
      // Stage 343
      const excludeLabelSuffix =
        !labelSuffix &&
        !excludeLabelPrefix &&
        req.query['excludeLabelSuffix'] !== undefined &&
        req.query['excludeLabelSuffix'] !== ''
          ? String(req.query['excludeLabelSuffix']).slice(0, 64)
          : undefined;
      // Stage 403
      const excludeLabelContains =
        !labelPrefix &&
        !labelSuffix &&
        !excludeLabelPrefix &&
        !excludeLabelSuffix &&
        req.query['excludeLabelContains'] !== undefined &&
        req.query['excludeLabelContains'] !== ''
          ? String(req.query['excludeLabelContains']).slice(0, 64)
          : undefined;
      // Stage 423
      const labelContains =
        !labelPrefix &&
        !labelSuffix &&
        !excludeLabelContains &&
        req.query['labelContains'] !== undefined &&
        req.query['labelContains'] !== ''
          ? String(req.query['labelContains']).slice(0, 64)
          : undefined;
      // Stage 481
      const label =
        !labelPrefix &&
        !labelSuffix &&
        !labelContains &&
        req.query['label'] !== undefined &&
        req.query['label'] !== ''
          ? String(req.query['label']).slice(0, 64)
          : undefined;
      // Stage 500
      const excludeLabel =
        !label &&
        req.query['excludeLabel'] !== undefined &&
        req.query['excludeLabel'] !== ''
          ? String(req.query['excludeLabel']).slice(0, 64)
          : undefined;
      const citySlugContains =
        !citySlug &&
        !citySlugPrefix &&
        !citySlugSuffix &&
        req.query['citySlugContains'] !== undefined &&
        req.query['citySlugContains'] !== ''
          ? String(req.query['citySlugContains']).slice(0, 48)
          : undefined;
      // Stage 443
      const excludeCitySlugContains =
        !citySlug &&
        !citySlugPrefix &&
        !citySlugSuffix &&
        !excludeCitySlug &&
        !excludeCitySlugPrefix &&
        !excludeCitySlugSuffix &&
        !citySlugContains &&
        req.query['excludeCitySlugContains'] !== undefined &&
        req.query['excludeCitySlugContains'] !== ''
          ? String(req.query['excludeCitySlugContains']).slice(0, 48)
          : undefined;
      res.json(
        await pinBook.listAddresses(user.sub, {
          sort,
          citySlug,
          limit,
          offset,
          labelPrefix,
          labelSuffix,
          hasLabel,
          hasCitySlug,
          citySlugPrefix,
          citySlugSuffix,
          excludeCitySlug,
          excludeCitySlugPrefix,
          excludeCitySlugSuffix,
          excludeLabelPrefix,
          excludeLabelSuffix,
          excludeLabelContains,
          labelContains,
          label,
          excludeLabel,
          citySlugContains,
          excludeCitySlugContains,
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
        items: { productId: string; quantity: number }[];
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
      const { storeId, productId, quantity } = req.body as {
        storeId: string;
        productId: string;
        quantity: number;
      };
      res
        .status(201)
        .json(await service.addItem(user.sub, storeId, productId, quantity ?? 1, deps));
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
        trimStock?: boolean;
      };
      const result = await service.checkout(user.sub, deps, {
        citySlug: body.citySlug,
        lat: body.lat,
        lng: body.lng,
        tipPaisa: body.tipPaisa,
        promoCode: body.promoCode,
        deliveryNote: body.deliveryNote,
        deliveryNoteCode: body.deliveryNoteCode,
        trimStock: body.trimStock,
      });
      res.status(201).json(result);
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
