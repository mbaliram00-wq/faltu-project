import { z } from 'zod';
import { isValidStatus } from './state-machine.js';

export const createOrderSchema = z.object({
  buyerId: z.string().uuid(),
  storeId: z.string().uuid(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
});

export const updateStatusSchema = z.object({
  status: z.string().refine(isValidStatus, { message: 'Invalid order status' }),
});
