import { z } from 'zod';

/** Path params for GET /inventory/:storeId/:productId */
export const getLevelParamsSchema = z.object({
  storeId: z.string().uuid(),
  productId: z.string().uuid(),
});

/** Path params for GET /inventory/:storeId */
export const storeIdParamsSchema = z.object({
  storeId: z.string().uuid(),
});

export const restockBodySchema = z.object({
  quantity: z.number().int().positive(),
});

/** Body for reserve/release/consume/promote operations. */
export const linesBodySchema = z.object({
  lines: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(50),
});

/** Cycle-count submit — absolute AVAILABLE per submitted line; 0 = shelf empty. */
export const countBodySchema = z.object({
  lines: z
    .array(
      z.object({
        productId: z.string().uuid(),
        countedQty: z.number().int().min(0),
      }),
    )
    .min(1)
    .max(50),
  reason: z.string().trim().min(1).max(200).optional(),
});

export type GetLevelParams = z.infer<typeof getLevelParamsSchema>;
export type StoreIdParams = z.infer<typeof storeIdParamsSchema>;
export type RestockBody = z.infer<typeof restockBodySchema>;
export type LinesBody = z.infer<typeof linesBodySchema>;
export type CountBody = z.infer<typeof countBodySchema>;
