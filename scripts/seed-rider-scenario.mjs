#!/usr/bin/env node
/**
 * Rider-app scenario seeder — puts the seed rider into a live state for UI
 * work and manual testing (the e2e suite runs to completion, so it never
 * leaves an offer or an active delivery behind).
 *
 * Requires: make dev + seeded DB + env (JWT_SECRET, PAYMENT_WEBHOOK_SECRET).
 *
 *   node scripts/seed-rider-scenario.mjs offer    # packed order → offer to seed rider
 *   node scripts/seed-rider-scenario.mjs active   # packed order → assigned to seed rider
 *   node scripts/seed-rider-scenario.mjs online   # just set the rider available
 *
 * Safe to re-run: every run creates a fresh order.
 */
import { createHmac } from 'node:crypto';
import { signToken } from '../packages/utils/dist/auth.js';
import { SEED } from '../packages/db/prisma/seed-ids.ts';

const API = process.env.API_URL ?? 'http://localhost:3000';
const WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET ?? 'dev-webhook-secret-change-me';

async function json(method, path, { token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function packedOrder() {
  const buyer = await signToken({ sub: SEED.buyerId, role: 'buyer' });
  const kitchen = await signToken({ sub: SEED.kitchenId, role: 'kitchen', storeId: SEED.storeId });
  const picker = await signToken({ sub: SEED.pickerId, role: 'picker', storeId: SEED.storeId });

  const order = await json('POST', '/orders', {
    token: buyer,
    body: { storeId: SEED.storeId, items: [{ productId: SEED.productId, quantity: 2 }] },
  });
  const payment = await json('POST', '/payments/checkout', { token: buyer, body: { orderId: order.id } });
  const hook = JSON.stringify({ paymentId: payment.id, gatewayTxId: `seed_${Date.now()}` });
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(hook).digest('hex');
  const confirmed = await fetch(`${API}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig },
    body: hook,
  });
  if (!confirmed.ok) throw new Error(`webhook ${confirmed.status}`);

  for (const [token, status] of [
    [kitchen, 'STORE_ACCEPTED'],
    [picker, 'PICKING'],
    [picker, 'PACKED'],
  ]) {
    await json('PATCH', `/orders/${order.id}/status`, { token, body: { status } });
  }
  return order.id;
}

async function main() {
  const mode = process.argv[2] ?? 'offer';
  const rider = await signToken({ sub: SEED.riderId, role: 'rider', storeId: SEED.storeId });

  if (mode === 'online' || mode === 'offer' || mode === 'active') {
    await json('POST', '/dispatch/availability', { token: rider, body: { online: true } });
    console.log('✓ rider online');
  }

  if (mode === 'online') return;

  const orderId = await packedOrder();
  console.log(`✓ order packed ${orderId}`);

  if (mode === 'active') {
    const admin = await signToken({ sub: SEED.adminId, role: 'admin' });
    const assigned = await json('POST', '/dispatch/assign', {
      token: admin,
      body: { orderId, riderId: SEED.riderId },
    });
    console.log(`✓ assigned to seed rider (${assigned.status ?? 'ASSIGNED'})`);
    return;
  }

  const admin = await signToken({ sub: SEED.adminId, role: 'admin' });
  // Pin the rider: ranking would otherwise need a fresh GPS ping and may skip
  // a rider who already has recent offer history.
  const offered = await json('POST', '/dispatch/offers', {
    token: admin,
    body: { orderId, riderId: SEED.riderId },
  });
  console.log(`✓ offers created: ${offered.count ?? '?'}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
