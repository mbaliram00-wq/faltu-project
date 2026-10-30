import { z } from 'zod';

const customizationSchema = z.object({
  name: z.string().min(1).max(64),
  // Empty value = priced add-on line ("Extra cheese", no modifier group).
  value: z.string().max(256),
  pricePaisa: z.number().int().nonnegative().optional(),
});

export const addItemBodySchema = z.object({
  storeId: z.string().uuid(),
  productId: z.string().uuid(),
  quantity: z.number().int().positive().max(99).default(1),
  customizations: z.array(customizationSchema).max(20).optional(),
});

/** Stage 22 lite — set absolute line qty (0 removes). */
export const setItemQuantityBodySchema = z.object({
  quantity: z.number().int().min(0).max(99),
});

const cartLineItemSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().positive().max(99),
  customizations: z.array(customizationSchema).max(20).optional(),
});

/** Stage 27/49 lite — saved delivery pin (+ optional label). */
export const deliveryPinBodySchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  citySlug: z.string().trim().min(1).max(48).optional(),
  /** Stage 49: human label (max 80) */
  label: z.string().trim().max(80).optional(),
});

/** Stage 50 lite — bulk set line quantities. */
export const setItemQuantitiesBodySchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().min(0).max(99),
      }),
    )
    .min(1)
    .max(50),
});

export const replaceCartBodySchema = z.object({
  storeId: z.string().uuid(),
  items: z.array(cartLineItemSchema).max(50),
});

/** Empty body ok; optional orderId (default = last DELIVERED for buyer). */
export const reorderBodySchema = z
  .object({
    orderId: z.string().uuid().optional(),
  })
  .default({});

/** Stage 15 lite promo apply (preview discount before checkout). */
export const applyPromoBodySchema = z.object({
  code: z.string().trim().min(1).max(32),
});
export const checkoutBodySchema = z
  .object({
    citySlug: z.string().min(1).max(48).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    /** Rider tip in paisa (0–50000). */
    tipPaisa: z.number().int().min(0).max(50_000).optional(),
    /** Stage 15 promo code (e.g. FREEDEL, SAVE50). */
    promoCode: z.string().trim().min(1).max(32).optional(),
    /** Stage 20 lite — delivery instruction (max 200). */
    deliveryNote: z.string().trim().max(200).optional(),
    /** Zomato parity — buyer kitchen instructions (max 500). */
    cookingInstructions: z.string().trim().max(500).optional(),
    /** Zomato parity — "don't send cutlery". */
    noCutlery: z.boolean().optional(),
    /** Stage 38: LEAVE_AT_DOOR | CALL_ON_ARRIVAL | DO_NOT_RING | OTHER */
    deliveryNoteCode: z
      .enum(['LEAVE_AT_DOOR', 'CALL_ON_ARRIVAL', 'DO_NOT_RING', 'OTHER'])
      .optional(),
    /** Stage 46: auto-trim stock shortfalls before checkout */
    trimStock: z.boolean().optional(),
    /** COD = pay at delivery (order advances without a PSP capture). */
    paymentMethod: z.enum(['PREPAID', 'COD']).optional(),
    /** Short-lived server quote; checkout revalidates it before order creation. */
    quoteId: z.string().uuid().optional(),
  })
  .refine(
    (b) =>
      (b.lat === undefined && b.lng === undefined) ||
      (b.lat !== undefined && b.lng !== undefined),
    { message: 'lat and lng must both be set or both omitted' },
  )
  .default({});
/** Preview a server-authoritative checkout quote. No order or stock reservation is created. */
export const checkoutQuoteBodySchema = z
  .object({
    citySlug: z.string().min(1).max(48).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    tipPaisa: z.number().int().min(0).max(50_000).optional(),
    promoCode: z.string().trim().min(1).max(32).optional(),
    deliveryNote: z.string().trim().max(200).optional(),
    cookingInstructions: z.string().trim().max(500).optional(),
    noCutlery: z.boolean().optional(),
    deliveryNoteCode: z.enum(['LEAVE_AT_DOOR', 'CALL_ON_ARRIVAL', 'DO_NOT_RING', 'OTHER']).optional(),
    paymentMethod: z.enum(['PREPAID', 'COD']).optional(),
  })
  .refine(
    (b) => (b.lat === undefined && b.lng === undefined) || (b.lat !== undefined && b.lng !== undefined),
    { message: 'lat and lng must both be set or both omitted' },
  )
  .default({});
