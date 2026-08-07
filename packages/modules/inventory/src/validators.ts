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

export type GetLevelParams = z.infer<typeof getLevelParamsSchema>;
export type StoreIdParams = z.infer<typeof storeIdParamsSchema>;
export type RestockBody = z.infer<typeof restockBodySchema>;
export type LinesBody = z.infer<typeof linesBodySchema>;
