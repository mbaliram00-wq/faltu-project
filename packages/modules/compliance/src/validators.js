import { z } from 'zod';
export const filingBodySchema = z.object({
    depositDate: z.string().datetime().optional(),
    receiptUrl: z
        .string()
        .url()
        .refine((u) => /^https?:/i.test(u), { message: 'receiptUrl must be http(s)' })
        .optional(),
});
//# sourceMappingURL=validators.js.map