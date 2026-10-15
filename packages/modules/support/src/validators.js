import { z } from 'zod';
import { SUPPORT_CASE_STATUSES, SUPPORT_INTENTS } from './types.js';
export const createCaseSchema = z.object({
    subject: z.string().trim().min(3).max(120),
    message: z.string().trim().min(3).max(2000),
    orderId: z.string().uuid().optional(),
});
export const replySchema = z.object({
    body: z.string().trim().min(1).max(2000),
});
export const updateCaseSchema = z.object({
    status: z.enum(SUPPORT_CASE_STATUSES).optional(),
    intent: z.enum(SUPPORT_INTENTS).optional(),
});
//# sourceMappingURL=validators.js.map