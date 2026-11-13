#!/usr/bin/env node
/**
 * Food duplicate-add post-check — one Cheese Burger line after the UI flow, then two
 * concurrent POSTs must merge (single line, qty ui+2).
 */

import { assertLocalTestTarget } from '../../../../scripts/local-test-target-guard.mjs';

const API = process.env.API_URL ?? process.env.E2E_API_BASE ?? 'http://localhost:3000';
assertLocalTestTarget(API, 'API_URL');
const SEED_BUYER = process.env.E2E_BUYER_ID ?? process.env.EXPO_PUBLIC_E2E_BUYER_ID ?? '11111111-1111-4111-8111-111111111111';
const PRODUCT = '61000000-0000-4000-8000-000000000141';
const STORE = '61000000-0000-4000-8000-000000000005';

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

  const before = await cart(token);
  const itemLines = (before.items ?? before.lines ?? []).filter(
    (l) => String(l.productId) === PRODUCT,
  );
  if (itemLines.length !== 1) {
    fail(`expected 1 UI-created item line, got ${JSON.stringify(before.items ?? before.lines)}`);
  }
  const uiQty = itemLines[0].quantity;
  if (uiQty < 1 || uiQty > 2) fail(`UI qty out of range: ${uiQty}`);

  const [a, b] = await Promise.all([
    req('POST', '/cart/items', { token, body: { storeId: STORE, productId: PRODUCT, quantity: 1 } }),
    req('POST', '/cart/items', { token, body: { storeId: STORE, productId: PRODUCT, quantity: 1 } }),
  ]);
  if (a.status >= 400 || b.status >= 400) {
    fail(`concurrent add failed: ${a.status} ${b.status} ${JSON.stringify(a.json ?? b.json)}`);
  }
  const after = await cart(token);
  const afterLines = (after.items ?? after.lines ?? []).filter(
    (l) => String(l.productId) === PRODUCT,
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
