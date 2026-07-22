import { Router } from 'express';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import { notFound } from '@faltu/utils/error';
import * as service from './service.js';
import { createOrderSchema, updateStatusSchema } from './validators.js';
import type { AuthPayload } from '@faltu/utils/auth';

export const orderRoutes: ReturnType<typeof Router> = Router();

orderRoutes.post('/', requireAuth, validate(createOrderSchema), async (req, res) => {
  const order = await service.createOrder(req.body);
  res.status(201).json(order);
});

orderRoutes.get('/:id', requireAuth, async (req, res) => {
  const order = await service.getOrder(req.params['id'] as string);
  if (!order) throw notFound('Order');
  res.json(order);
});

orderRoutes.get('/', requireAuth, async (req, res) => {
  const orders = await service.listOrders(String(req.query['buyerId'] ?? ''));
  res.json(orders);
});

orderRoutes.patch('/:id/status', requireAuth, validate(updateStatusSchema), async (req, res) => {
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
  const order = await service.transitionOrder(req.params['id'] as string, req.body.status, user.sub);
  if (!order) throw notFound('Order');
  res.json(order);
});
