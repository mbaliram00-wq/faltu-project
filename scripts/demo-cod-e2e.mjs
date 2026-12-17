#!/usr/bin/env node
/**
 * COD lifecycle smoke (no browser, no PSP).
 *
 *   API_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 pnpm demo:cod
 *
 * Covers the only tender the monolith currently enables: Cash on Delivery.
 * Order → dark-store auto-accept → pick → pack → assign → handover → deliver
 * (buyer OTP) → COD collection with keyed replay → inventory consumption.
 *
 * `pnpm demo:e2e` remains the full prepaid lifecycle smoke; it needs an
 * authorized YouPI sandbox and is not runnable with prepaid disabled.
 */
import { assertLocalTestTarget } from './local-test-target-guard.mjs';
import { createSession } from '../packages/utils/dist/auth.js';
import { Redis } from 'ioredis';

const API = process.env.API_URL ?? 'http://localhost:3000';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
assertLocalTestTarget(API, 'API_URL');
assertLocalTestTarget(REDIS_URL, 'REDIS_URL');

if (!process.env.OTP_HMAC_SECRET) {
  process.env.OTP_HMAC_SECRET = 'development-secret-not-for-production';
}

const redis = new Redis(REDIS_URL);
const kv = {
  get: (k) => redis.get(k),
  set: (k, v, ttl) => redis.set(k, v, 'EX', ttl),
  del: (k) => redis.del(k),
};

const SEED = {
  buyerId: '11111111-1111-4111-8111-111111111111',
  adminId: '99999999-9999-4999-8999-999999999999',
  partnerId: '88888888-8888-4888-8888-888888888888',
  pickerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  riderId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  storeId: '22222222-2222-4222-8222-222222222222',
  productId: '33333333-3333-4333-8333-333333333333',
  // City anchor 28.4595/77.0266 with a 3 km dark-store radius: this point is
  // ~200 m away, so it exercises the real serviceability contract.
  deliveryLat: 28.461,
  deliveryLng: 77.028,
  // Same city, ~8 km out: must be refused by the radius check.
  outOfZoneLat: 28.5,
  outOfZoneLng: 77.1,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function signToken(payload) {
  const { token } = await createSession(kv, payload);
  return token;
}

async function request(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function waitForStatus(orderId, token, status, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    const order = await request('GET', `/orders/${orderId}`, { token });
    if (order.status === status) return order;
    await sleep(250);
  }
  throw new Error(`order ${orderId} never reached ${status}`);
}

async function proveDelivery(orderId, riderToken, buyerToken) {
  const challenge = await request('POST', `/orders/${orderId}/delivery-proof/otp`, {
    token: riderToken,
    body: {},
  });
  let otp = challenge.devOtp;
  if (!otp) {
    const notes = await request('GET', '/notifications?type=ORDER&limit=50', { token: buyerToken });
    const rows = Array.isArray(notes) ? notes : notes.data ?? [];
    const note = rows.find(
      (n) => n.data?.orderId === orderId && /^\d{4,8}$/.test(String(n.data?.otp ?? '')),
    );
    otp = note?.data?.otp;
  }
  if (!/^\d{4,8}$/.test(String(otp ?? ''))) {
    throw new Error(`no buyer delivery OTP for order ${orderId}`);
  }
  const proof = await request('POST', `/orders/${orderId}/delivery-proof`, {
    token: riderToken,
    body: { type: 'OTP', otp },
  });
  if (proof.orderStatus !== 'DELIVERED') {
    throw new Error(`delivery proof did not deliver: ${JSON.stringify(proof)}`);
  }
}

async function main() {
  const health = await request('GET', '/health');
  if (health.status !== 'ok' && health.status !== 'degraded') {
    throw new Error(`API unhealthy: ${JSON.stringify(health)}`);
  }
  console.log('✓ health', health.status);

  // The guarded seed writes the 24h demo-city overlay only when REDIS_URL is
  // exported. Without it real Gurgaon hours (07:00-23:30 IST) apply and the
  // in-zone order fails 409 STORE_CLOSED at night. Fail with the cause instead.
  const cityOverlay = JSON.parse((await kv.get('faltu:city:gurgaon')) ?? 'null');
  if (cityOverlay?.openLocal !== '00:00' || cityOverlay?.closeLocal !== '00:00') {
    throw new Error('faltu:city:gurgaon 24h overlay missing — seed with REDIS_URL exported (ci.yml seed step)');
  }
  console.log('✓ demo city overlay is 24h');

  const buyer = await signToken({ sub: SEED.buyerId, role: 'buyer' });
  const admin = await signToken({ sub: SEED.adminId, role: 'admin' });
  const partner = await signToken({ sub: SEED.partnerId, role: 'partner', storeId: SEED.storeId });
  const picker = await signToken({ sub: SEED.pickerId, role: 'picker', storeId: SEED.storeId });
  const rider = await signToken({ sub: SEED.riderId, role: 'rider', storeId: SEED.storeId });

  const inventoryPath = `/inventory/${SEED.storeId}/${SEED.productId}`;
  const invBefore = await request('GET', inventoryPath, { token: admin });

  const orderBody = (lat, lng) => ({
    storeId: SEED.storeId,
    items: [{ productId: SEED.productId, quantity: 1 }],
    paymentMethod: 'COD',
    deliveryLat: lat,
    deliveryLng: lng,
  });

  const outOfZone = await request('POST', '/orders', {
    token: buyer,
    headers: { 'Idempotency-Key': `demo-cod.ooz.${Date.now()}` },
    body: orderBody(SEED.outOfZoneLat, SEED.outOfZoneLng),
  }).then(() => null, (e) => e);
  if (outOfZone?.status !== 409 || outOfZone?.data?.error?.details?.code !== 'NOT_SERVICEABLE') {
    throw new Error(`out-of-zone order must be refused: ${JSON.stringify(outOfZone?.data ?? outOfZone)}`);
  }
  console.log('✓ out-of-zone delivery refused (NOT_SERVICEABLE)');

  const created = await request('POST', '/orders', {
    token: buyer,
    headers: { 'Idempotency-Key': `demo-cod.${Date.now()}` },
    body: orderBody(SEED.deliveryLat, SEED.deliveryLng),
  });
  if (!['PAYMENT_CONFIRMED', 'STORE_ACCEPTED'].includes(created.status)) {
    throw new Error(`COD order should be server-confirmed at creation: ${created.status}`);
  }
  const orderId = created.id;
  console.log('✓ COD order', orderId, created.status, created.totalPaisa);

  const accepted = await waitForStatus(orderId, buyer, 'STORE_ACCEPTED');
  console.log('✓ dark store auto-accepted');

  await request('PATCH', `/orders/${orderId}/status`, {
    token: picker,
    body: { status: 'PICKING' },
  });
  const picklist = await request('GET', `/orders/${orderId}/picklist`, { token: picker });
  const line = picklist.items?.[0];
  if (!line) throw new Error('picklist has no line');
  await request('PATCH', `/orders/${orderId}/picklist/item`, {
    token: picker,
    body: { productId: line.productId, pickedQty: line.quantity },
  });
  await request('PATCH', `/orders/${orderId}/status`, { token: picker, body: { status: 'PACKING' } });
  await request('PATCH', `/orders/${orderId}/status`, { token: picker, body: { status: 'PACKED' } });
  console.log('✓ picked and packed', line.quantity);

  await request('POST', '/dispatch/assign', {
    token: partner,
    body: { orderId, riderId: SEED.riderId },
  });
  await waitForStatus(orderId, picker, 'ASSIGNED');
  const handover = await request('POST', `/orders/${orderId}/pickup-handover`, {
    token: picker,
    body: {},
  });
  if (!handover?.handoverCode) throw new Error('pickup-handover issuance failed');
  await request('PATCH', `/orders/${orderId}/status`, {
    token: rider,
    body: { status: 'PICKED_UP', handoverCode: handover.handoverCode },
  });
  await request('PATCH', `/orders/${orderId}/status`, { token: rider, body: { status: 'IN_TRANSIT' } });
  await proveDelivery(orderId, rider, buyer);
  console.log('✓ assigned, picked up, delivered with buyer OTP');

  const delivered = await waitForStatus(orderId, buyer, 'DELIVERED');
  const due = await request('GET', `/orders/${orderId}/cod`, { token: rider });
  if (due.duePaisa !== delivered.totalPaisa || due.collectedPaisa !== 0) {
    throw new Error(`COD due must equal total before collection: ${JSON.stringify(due)}`);
  }
  const collectKey = `demo-cod.${orderId.slice(0, 8)}.a`;
  const collected = await request('POST', `/orders/${orderId}/cod/collect`, {
    token: rider,
    headers: { 'Idempotency-Key': collectKey },
    body: { amountPaisa: delivered.totalPaisa, method: 'CASH' },
  });
  // duePaisa is the order's COD total (fixed); outstandingPaisa is the balance.
  if (collected.collectedPaisa !== delivered.totalPaisa || collected.outstandingPaisa !== 0) {
    throw new Error(`COD collection incomplete: ${JSON.stringify(collected)}`);
  }
  const replayed = await request('POST', `/orders/${orderId}/cod/collect`, {
    token: rider,
    headers: { 'Idempotency-Key': collectKey },
    body: { amountPaisa: delivered.totalPaisa, method: 'CASH' },
  });
  if (replayed.collectedPaisa !== collected.collectedPaisa) {
    throw new Error(`keyed COD replay changed the ledger: ${JSON.stringify(replayed)}`);
  }
  console.log('✓ COD collected and keyed replay is idempotent', collected.collectedPaisa);

  const conflict = await request('POST', `/orders/${orderId}/cod/collect`, {
    token: rider,
    headers: { 'Idempotency-Key': collectKey },
    body: { amountPaisa: delivered.totalPaisa - 1, method: 'CASH' },
  }).then(() => null, (e) => e);
  if (conflict?.status !== 409) {
    throw new Error(`same COD key with a different amount must conflict, got ${conflict?.status}`);
  }
  console.log('✓ COD key reuse with a different amount rejected');

  const invAfter = await request('GET', inventoryPath, { token: admin });
  if (invAfter.consumed < invBefore.consumed + 1 || invAfter.available > invBefore.available - 1) {
    throw new Error(
      `inventory not consumed by delivery: before=${JSON.stringify(invBefore)} after=${JSON.stringify(invAfter)}`,
    );
  }
  console.log('✓ inventory consumed', invBefore.available, '→', invAfter.available);

  // Canonical lifecycle audit trail: every commercial transition is recorded
  // once, in order, and reachable by the buyer.
  const events = await request('GET', `/orders/${orderId}/events?limit=200`, { token: buyer });
  if (!Array.isArray(events)) throw new Error(`events must be a list: ${JSON.stringify(events)}`);
  const toStatus = events.map((e) => e.toStatus);
  for (const expected of ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
    if (!toStatus.includes(expected)) {
      throw new Error(`event trail missing ${expected}: ${JSON.stringify(toStatus)}`);
    }
  }
  console.log('✓ canonical order events', toStatus.length);

  const notes = await request('GET', '/notifications?limit=50', { token: buyer });
  const rows = Array.isArray(notes) ? notes : notes?.data ?? [];
  const orderNotes = rows.filter((n) => n.data?.orderId === orderId);
  if (orderNotes.length === 0) {
    throw new Error(`no buyer notification references order ${orderId}`);
  }
  console.log('✓ buyer notifications for this order', orderNotes.length);
}

main()
  .then(async () => {
    await redis.quit();
    console.log('\nCOD e2e smoke passed.');
  })
  .catch(async (error) => {
    await redis.quit().catch(() => undefined);
    console.error('\nCOD e2e FAILED:', error.message);
    process.exitCode = 1;
  });
