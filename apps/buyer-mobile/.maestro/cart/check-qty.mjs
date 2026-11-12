#!/usr/bin/env node
/**
 * Rapid-qty post-check — the UI flow burst-tapped the butter line to N;
 * the server cart must hold exactly ONE butter line at exactly N (a lost
 * update or a duplicated line fails here).
 *
 *   node check-qty.mjs <expectedQty>
 * Exit 0 = pass, 1 = fail.
 */

import { assertLocalTestTarget } from '../../../../scripts/local-test-target-guard.mjs';

const API = process.env.API_URL ?? process.env.E2E_API_BASE ?? 'http://localhost:3000';
assertLocalTestTarget(API, 'API_URL');
const SEED_BUYER = process.env.E2E_BUYER_ID ?? process.env.EXPO_PUBLIC_E2E_BUYER_ID ?? '11111111-1111-4111-8111-111111111111';
const BUTTER = '33333333-3333-4333-8333-333333333302';

const expected = Number(process.argv[2] ?? '');
if (!Number.isInteger(expected) || expected < 1) {
  console.error('rapid-qty check FAIL: pass expectedQty as argv[2]');
  process.exit(1);
}

async function req(method, path, { token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body */
  }
  return { status: res.status, json };
}

function fail(msg) {
  console.error(`rapid-qty check FAIL: ${msg}`);
  process.exit(1);
}

async function main() {
  const login = await req('POST', '/auth/dev-login', { body: { userId: SEED_BUYER, role: 'buyer' } });
  if (login.status !== 200) fail(`dev-login ${login.status}`);

  const cart = await req('GET', '/cart/', { token: login.json.token });
  if (cart.status !== 200) fail(`GET cart ${cart.status}`);
  const lines = (cart.json.items ?? cart.json.lines ?? []).filter((l) => String(l.productId) === BUTTER);
  if (lines.length !== 1) fail(`expected 1 butter line, got ${lines.length}`);
  if (lines[0].quantity !== expected) {
    fail(`server qty ${lines[0].quantity} != UI qty ${expected} (lost/duplicated update)`);
  }
  console.log(JSON.stringify({ ok: true, qty: lines[0].quantity, lines: lines.length }));
}

main().catch((err) => {
  console.error(`rapid-qty check FAIL: ${err.message}`);
  process.exit(1);
});
