import { z } from 'zod';
import { isValidStatus } from './state-machine.js';
import { RETURN_REASON_CODES, MAX_RETURN_EVIDENCE_COUNT, MAX_RETURN_EVIDENCE_LEN } from './note.js';

export const createOrderSchema = z.object({
  storeId: z.string().uuid(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        /** Food customizations; priced add-ons fold into the line unit price. */
        customizations: z
          .array(
            z.object({
              name: z.string().min(1).max(64),
              value: z.string().max(256),
              pricePaisa: z.number().int().nonnegative().optional(),
            }),
          )
          .max(20)
          .optional(),
      }),
    )
    .min(1),
  /** Stage 20 lite — delivery instruction for rider/picker. */
  deliveryNote: z.string().trim().max(200).optional(),
  /** Zomato parity — buyer kitchen instructions ("less spicy"); PATCH /:id/cooking-instructions edits later. */
  cookingInstructions: z.string().trim().max(500).optional(),
  /** Zomato parity — "don't send cutlery". */
  noCutlery: z.boolean().optional(),
  /** Stage 38: LEAVE_AT_DOOR | CALL_ON_ARRIVAL | DO_NOT_RING | OTHER */
  deliveryNoteCode: z
    .enum(['LEAVE_AT_DOOR', 'CALL_ON_ARRIVAL', 'DO_NOT_RING', 'OTHER'])
    .optional(),
  /** Fraud velocity fingerprints — optional (missing → rule skipped). */
  deviceId: z.string().trim().max(128).optional(),
  deliveryAddress: z.string().trim().max(500).optional(),
  /** Drop-off coordinates — both or neither; out-of-range is a 400. */
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  /** PREPAID (default) or COD — COD sets codDuePaisa to the order total. */
  paymentMethod: z.enum(['PREPAID', 'COD']).optional(),
});

/** Phase 4 — proof of delivery submission (OTP / photo / signature). */
export const deliveryProofSchema = z.object({
  type: z.enum(['OTP', 'PHOTO', 'SIGNATURE']),
  otp: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, 'otp must be 4–8 digits')
    .optional(),
  photoId: z.string().uuid().optional(),
  contentType: z.string().trim().max(128).optional(),
});

/** Store-side pickup handover code issuance (partner/manager/kitchen). */
export const pickupHandoverIssueSchema = z.object({});

/** Rider submission of a pickup handover code. */
export const pickupHandoverSubmitSchema = z.object({
  handoverCode: z.string().trim().min(4).max(32),
});

/** Phase 4 — COD cash collection by the rider. */
export const codCollectSchema = z.object({
  amountPaisa: z.number().int().positive(),
  method: z.enum(['CASH', 'UPI']).optional(),
});

export const updateStatusSchema = z.object({
  status: z.string().refine(isValidStatus, { message: 'Invalid order status' }),
  /**
   * Optional rider-supplied context (e.g. a failed-delivery reason code).
   * Persisted as the order event note — never parsed, never trusted beyond
   * its length cap.
   */
  reason: z.string().trim().min(1).max(200).optional(),
  /**
   * Kitchen prep minutes the restaurant commits to on STORE_ACCEPTED
   * (Zomato KPT). Displayed, never enforced; ignored on other transitions.
   */
  prepMinutes: z.number().int().min(1).max(180).optional(),
  handoverCode: z.string().trim().min(4).max(32).optional(),
  /** R7: support cancellation refund authorization; ignored for other roles. */
  caseId: z.string().uuid().optional(),
});

/** Stage 4 lite — add lines after PAYMENT_CONFIRMED (5 min window). */
export const addItemsSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive().max(99),
        /** Priced add-ons fold into the added line's unit price. */
        customizations: z
          .array(
            z.object({
              name: z.string().min(1).max(64),
              value: z.string().max(256),
              pricePaisa: z.number().int().nonnegative().optional(),
            }),
          )
          .max(20)
          .optional(),
      }),
    )
    .min(1)
    .max(20),
});

/** Substitution V1 — picker swaps an out-of-stock item during PICKING. */
export const substituteSchema = z.object({
  productId: z.string().uuid(),
  substituteProductId: z.string().uuid(),
});

/** Stage 6 + 32 lite — buyer return request (optional free-text + code + evidence URLs). */
export const requestReturnSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
    /** Stage 32: DAMAGED | WRONG_ITEM | EXPIRED | QUALITY | OTHER | UNDERWEIGHT | MISSING */
    code: z.enum(RETURN_REASON_CODES).optional(),
    /** Stage 6: buyer-supplied evidence (image URLs), max 4 × 500 chars. */
    evidence: z
      .array(z.string().trim().max(MAX_RETURN_EVIDENCE_LEN))
      .max(MAX_RETURN_EVIDENCE_COUNT)
      .optional(),
    /** D.1: forensics photo URL (merged into evidence for persistence). */
    photoUrl: z.string().trim().max(MAX_RETURN_EVIDENCE_LEN).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.evidence?.length && !v.code && !v.reason?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['evidence'],
        message: 'evidence requires a reason code or reason text',
      });
    }
  });

/** Stage 17 lite — buyer order rating. */
export const rateOrderSchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
});

/** Stage 29–31 lite — optional cancel free-text + structured code. */
export const cancelOrderSchema = z
  .object({
    reason: z.string().trim().max(200).optional(),
    /** Stage 31: CHANGED_MIND | FOUND_CHEAPER | TOO_SLOW | DUPLICATE | OTHER */
    code: z
      .enum(['CHANGED_MIND', 'FOUND_CHEAPER', 'TOO_SLOW', 'DUPLICATE', 'OTHER'])
      .optional(),
    /** R7: support cancellation refund authorization; ignored for other roles. */
    caseId: z.string().uuid().optional(),
  })
  .default({});

/**
 * Merchant refusal of a live order (ETERNAL_SPLIT Mode F).
 * `productIds` is required for IOOS and must name lines of the order —
 * those items stop being listed afterwards.
 */
export const merchantRejectSchema = z.object({
  code: z.enum(['IOOS', 'KITCHEN_CLOSED', 'TOO_BUSY', 'OTHER']),
  reason: z.string().trim().max(200).optional(),
  productIds: z.array(z.string().trim().min(1)).min(1).max(20).optional(),
});

/** Merchant answering a parked buyer cancel (ETERNAL_SPLIT Mode F). */
export const macDecisionSchema = z.object({
  decision: z.enum(['confirm', 'deny']),
});

/** Stage 33/38 lite — edit delivery note post-place (empty string clears; optional code). */
export const updateDeliveryNoteSchema = z.object({
  deliveryNote: z.string().max(200).optional().default(''),
  /** Stage 38 structured note type */
  code: z.enum(['LEAVE_AT_DOOR', 'CALL_ON_ARRIVAL', 'DO_NOT_RING', 'OTHER']).optional(),
});

/** Stage 40 lite — post-delivery tip add-on (paisa). */
export const addTipExtraSchema = z.object({
  tipPaisa: z.number().int().positive().max(50_000),
});

/** B.5 — autonomous CX agent chat query. */
export const cxSchema = z.object({
  orderId: z.string().trim().min(1).max(64),
  query: z.string().trim().min(1).max(500),
});

/** D.1 — return photo forensics submission (buyer). */
export const returnPhotoSchema = z.object({
  photoUrl: z.string().trim().min(1).max(MAX_RETURN_EVIDENCE_LEN),
});
