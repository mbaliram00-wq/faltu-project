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

export type GetLevelParams = z.infer<typeof getLevelParamsSchema>;
export type StoreIdParams = z.infer<typeof storeIdParamsSchema>;
export type RestockBody = z.infer<typeof restockBodySchema>;
