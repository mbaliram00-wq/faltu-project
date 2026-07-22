import { Router } from 'express';
import { z } from 'zod';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import { notFound } from '@faltu/utils/error';
import * as service from './service.js';

export const paymentRoutes: ReturnType<typeof Router> = Router();

const checkoutSchema = z.object({
  orderId: z.string().uuid(),
  amountPaisa: z.number().int().positive(),
  provider: z.string(),
});

paymentRoutes.post('/checkout', requireAuth, validate(checkoutSchema), async (req, res) => {
  const user = (req as unknown as Record<string, unknown>).user as { sub: string } | undefined;
  const input = { ...req.body, userId: user?.sub ?? 'anon' };
  const payment = await service.createCheckout(input);
  res.status(201).json(payment);
});

paymentRoutes.get('/:id', async (req, res) => {
  const id = req.params['id'] as string;
  const payment = await service.getPayment(id);
  if (!payment) throw notFound('Payment');
  res.json(payment);
});

paymentRoutes.post('/:id/confirm', requireAuth, async (req, res) => {
  const id = req.params['id'] as string;
  const { gatewayTxId } = z.object({ gatewayTxId: z.string() }).parse(req.body);
  const payment = await service.confirmPayment(id, gatewayTxId);
  if (!payment) throw notFound('Payment');
  res.json(payment);
});
