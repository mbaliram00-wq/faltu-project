import { Router } from 'express';
import { z } from 'zod';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';

export const catalogRoutes: ReturnType<typeof Router> = Router();

const productParams = z.object({ id: z.string().uuid() });

catalogRoutes.get('/products', async (_req, res) => {
  res.json([]);
});

catalogRoutes.get('/products/:id', requireAuth, validate(productParams, 'params'), async (req, res) => {
  res.json({ id: req.params['id'], name: 'Sample Product', pricePaisa: 10000 });
});
