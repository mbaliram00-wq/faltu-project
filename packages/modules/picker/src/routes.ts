import { Router } from 'express';
import { z } from 'zod';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import * as service from './service.js';

export const pickerRoutes: ReturnType<typeof Router> = Router();

const getPicklistParams = z.object({ orderId: z.string().uuid() });

pickerRoutes.get('/picklist/:orderId', requireAuth, validate(getPicklistParams, 'params'), async (req, res) => {
  const picklist = await service.getPicklist(req.params['orderId'] as string);
  res.json(picklist);
});
