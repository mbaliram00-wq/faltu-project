import { Router } from 'express';
import { z } from 'zod';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';

export const notificationRoutes: ReturnType<typeof Router> = Router();

// ponytail: in-memory push stub
const sendSchema = z.object({
  userId: z.string().uuid(),
  type: z.string(),
  content: z.record(z.string(), z.unknown()),
});

notificationRoutes.post('/send', requireAuth, validate(sendSchema), async (_req, res) => {
  res.json({ sent: true });
});
