#!/usr/bin/env node
/**
 * E2E fixtures for the Buyer app (Maestro flows).
 *
 *   node scripts/e2e-fixtures.mjs clear-cart            # seed buyer cart reset
 *   node scripts/e2e-fixtures.mjs fresh-account <tag>   # register isolated buyer, print JSON
 *   node scripts/e2e-fixtures.mjs orders-count [sinceISO] # print order count (stdout = integer)
 *   node scripts/e2e-fixtures.mjs newest-status         # print newest order status (stdout = string)
 *
 * Deterministic accounts:
 *   - seed buyer 11111111-1111-4111-8111-111111111111 (prisma seed) for shared journeys
 *   - fresh-account registers e2e-<tag>-<epoch>@faltu.test — empty cart, no orders,
 *     unique per run so flows never see another run's data.
 *
 * Requires: monolith up with AUTH_DEV_LOGIN=1 (docker-compose default).
 * Never touches production; no payment credentials involved.
 */

import { assertLocalTestTarget } from './local-test-target-guard.mjs';

const API = process.env.API_URL ?? 'http://localhost:3000';
assertLocalTestTarget(API, 'API_URL');
const SEED_BUYER = '11111111-1111-4111-8111-111111111111';
const E2E_BUYER = process.env.E2E_BUYER_ID?.trim() || SEED_BUYER;
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(E2E_BUYER)) {
  throw new Error('E2E_BUYER_ID must be a UUID v4.');
}

async function req(method, path, { token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error body */
  }
  return { status: res.status, json };
}

async function mintToken(userId) {
  const r = await req('POST', '/auth/dev-login', { body: { userId, role: 'buyer' } });
  if (r.status !== 200) {
    throw new Error(`dev-login failed ${r.status}: ${JSON.stringify(r.json)}`);
  }
  return r.json.token;
}

async function clearCart(token) {
  const r = await req('DELETE', '/cart/', { token });
  if (r.status >= 400 && r.status !== 404) {
    throw new Error(`cart clear failed ${r.status}: ${JSON.stringify(r.json)}`);
  }
  return r.status;
}

async function health() {
  try {
    const r = await fetch(`${API}/health`);
    return r.ok;
  } catch {
    return false;
  }
}

/** GET /orders (buyer scope, createdAt desc, limit 200). Optional since=ISO window. */
async function listOrders(token, since) {
  const q = since ? `?since=${encodeURIComponent(since)}` : '';
  const r = await req('GET', `/orders${q}`, { token });
  if (r.status !== 200) {
    throw new Error(`orders list failed ${r.status}: ${JSON.stringify(r.json)}`);
  }
  return Array.isArray(r.json) ? r.json : [];
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (!(await health())) {
    console.error(`E2E fixtures: backend not reachable at ${API}`);
    process.exit(2);
  }
  if (cmd === 'clear-cart') {
    const token = await mintToken(E2E_BUYER);
    const status = await clearCart(token);
    console.log(JSON.stringify({ ok: true, cmd, status, userId: E2E_BUYER }));
  } else if (cmd === 'fresh-account') {
    const tag = (arg ?? 'run').replace(/[^a-z0-9-]/gi, '');
    const email = `e2e-${tag}-${Date.now()}@faltu.test`;
    const reg = await req('POST', '/auth/register', { body: { email } });
    if (reg.status !== 201) {
      throw new Error(`register failed ${reg.status}: ${JSON.stringify(reg.json)}`);
    }
    const token = await mintToken(reg.json.userId);
    await clearCart(token);
    // Do not print bearer tokens into shell history or E2E artifacts. The app
    // signs in through its __DEV__ login seam using EXPO_PUBLIC_E2E_BUYER_ID.
    console.log(JSON.stringify({ ok: true, cmd, userId: reg.json.userId, email }));
  } else if (cmd === 'orders-count') {
    // Plain integer on stdout — wrapper scripts do arithmetic on it.
    const token = await mintToken(E2E_BUYER);
    const orders = await listOrders(token, arg);
    console.log(orders.length);
  } else if (cmd === 'newest-status') {
    // Plain status string on stdout — wrapper scripts compare it.
    const token = await mintToken(E2E_BUYER);
    const orders = await listOrders(token);
    if (orders.length === 0) {
      throw new Error('newest-status: no orders for the selected E2E buyer');
    }
    console.log(orders[0].status);
  } else {
    console.error('usage: e2e-fixtures.mjs <clear-cart|fresh-account [tag]|orders-count [sinceISO]|newest-status>');
    process.exit(64);
  }
}

main().catch((err) => {
  console.error(`E2E fixtures: ${err.message}`);
  process.exit(1);
});
