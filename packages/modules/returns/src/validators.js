import { z } from 'zod';
import { RETURN_REASON_CODES, RETURN_RESOLUTION_TYPES } from './types.js';
export const createReturnSchema = z.object({
    orderId: z.string().uuid(),
    reasonCode: z.enum(RETURN_REASON_CODES),
    description: z.string().trim().max(1000).optional(),
    /** Partial-line return: the OrderItem ids being returned (empty/absent = whole order). */
    orderItemIds: z.array(z.string().uuid()).max(50).optional(),
    /** Aligned with the order module's MAX_RETURN_EVIDENCE_COUNT (4). */
    evidenceUrls: z
        .array(z
        .string()
        .url()
        .refine((u) => /^https?:/i.test(u), { message: 'evidence URL must be http(s)' }))
        .max(4)
        .optional(),
});
export const inspectReturnSchema = z.object({
    verified: z.boolean(),
    notes: z.string().trim().max(1000).optional(),
    fssaiFlag: z.boolean().optional(),
});
export const resolveReturnSchema = z.object({
    type: z.enum(RETURN_RESOLUTION_TYPES),
    amountPaisa: z.number().int().min(0).optional(),
    notes: z.string().trim().max(1000).optional(),
});
//# sourceMappingURL=validators.js.map