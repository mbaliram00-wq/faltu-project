import { Router } from 'express';
import { z } from 'zod';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import * as service from './service.js';

export const dispatchRoutes: ReturnType<typeof Router> = Router();

const assignSchema = z.object({ orderId: z.string().uuid() });

dispatchRoutes.post('/assign', requireAuth, validate(assignSchema), async (req, res) => {
  const offer = await service.assignRider(req.body.orderId);
  res.json(offer);
});
