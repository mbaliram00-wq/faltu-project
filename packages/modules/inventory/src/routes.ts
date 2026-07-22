import { Router } from 'express';
import { z } from 'zod';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import * as service from './service.js';

export const inventoryRoutes: ReturnType<typeof Router> = Router();

const getLevelParams = z.object({ storeId: z.string().uuid(), productId: z.string().uuid() });

inventoryRoutes.get('/:storeId/:productId', requireAuth, validate(getLevelParams, 'params'), async (req, res) => {
  const level = await service.getLevel(req.params['storeId'] as string, req.params['productId'] as string);
  res.json(level);
});
