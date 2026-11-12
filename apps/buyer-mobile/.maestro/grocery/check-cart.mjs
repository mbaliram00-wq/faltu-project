#!/usr/bin/env node
/**
 * Duplicate-add post-check — asserts the seed buyer's cart has exactly ONE
 * butter line after the UI flow, then hammers the API with two concurrent
 * POSTs and asserts the merge increments (single line, qty 1+2 = 3).
 * Owned by the grocery workstream; called from run-duplicate-add.sh AFTER the
 * flow (the next runner preflight clears the cart anyway).
 *
 *   node check-cart.mjs
 * Exit 0 = pass, 1 = fail.
 */

import { assertLocalTestTarget } from '../../../../scripts/local-test-target-guard.mjs';

const API = process.env.API_URL ?? process.env.E2E_API_BASE ?? 'http://localhost:3000';
assertLocalTestTarget(API, 'API_URL');
const SEED_BUYER = process.env.E2E_BUYER_ID ?? process.env.EXPO_PUBLIC_E2E_BUYER_ID ?? '11111111-1111-4111-8111-111111111111';
const BUTTER = '33333333-3333-4333-8333-333333333333';
const STORE = '22222222-2222-4222-8222-222222222222';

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

async function cart(token) {
  const r = await req('GET', '/cart/', { token });
  if (r.status !== 200) throw new Error(`GET cart failed ${r.status}`);
  return r.json;
}

function fail(msg) {
  console.error(`duplicate-add check FAIL: ${msg}`);
  process.exit(1);
}

async function main() {
  const login = await req('POST', '/auth/dev-login', { body: { userId: SEED_BUYER, role: 'buyer' } });
  if (login.status !== 200) fail(`dev-login ${login.status}`);
  const token = login.json.token;

  // 1) UI flow must have left exactly one butter line at qty 1–2.
  const before = await cart(token);
  const butterLines = (before.items ?? before.lines ?? []).filter(
    (l) => String(l.productId) === BUTTER,
  );
  if (butterLines.length !== 1) {
    fail(`expected 1 UI-created butter line, got ${JSON.stringify(before.items ?? before.lines)}`);
  }
  const uiQty = butterLines[0].quantity;
  if (uiQty < 1 || uiQty > 2) fail(`UI qty out of range: ${uiQty}`);

  // 2) Two concurrent adds → merge must increment, never duplicate the line.
  const [a, b] = await Promise.all([
    req('POST', '/cart/items', { token, body: { storeId: STORE, productId: BUTTER, quantity: 1 } }),
    req('POST', '/cart/items', { token, body: { storeId: STORE, productId: BUTTER, quantity: 1 } }),
  ]);
  if (a.status >= 400 || b.status >= 400) {
    fail(`concurrent add failed: ${a.status} ${b.status} ${JSON.stringify(a.json ?? b.json)}`);
  }
  const after = await cart(token);
  const afterLines = (after.items ?? after.lines ?? []).filter(
    (l) => String(l.productId) === BUTTER,
  );
  if (afterLines.length !== 1) {
    fail(`duplicate line after concurrent adds: ${JSON.stringify(after.items ?? after.lines)}`);
  }
  const expect = uiQty + 2;
  if (afterLines[0].quantity !== expect) {
    fail(`merge did not increment: qty=${afterLines[0].quantity}, expected ${expect}`);
  }
  console.log(JSON.stringify({ ok: true, uiQty, mergedQty: afterLines[0].quantity, lines: afterLines.length }));
}

main().catch((err) => {
  console.error(`duplicate-add check FAIL: ${err.message}`);
  process.exit(1);
});
