#!/usr/bin/env node
/**
 * Delivery-pin fixture for the cart "no address" flow.
 *
 *   node pins.mjs snapshot            # print current /cart/pins items (JSON)
 *   node pins.mjs clear               # drop every saved pin
 *   node pins.mjs restore '<json>'    # re-add the pins from a snapshot
 *
 * Same isolation pattern as grocery's stock.mjs: API-state manipulation lives
 * in bash/node wrappers, never inside the device flow. Always restore.
 */
import { assertLocalTestTarget } from '../../../../scripts/local-test-target-guard.mjs';

const API = process.env.API_URL ?? process.env.E2E_API_BASE ?? 'http://localhost:3000';
assertLocalTestTarget(API, 'API_URL');
const SEED_BUYER = process.env.E2E_BUYER_ID ?? process.env.EXPO_PUBLIC_E2E_BUYER_ID ?? '11111111-1111-4111-8111-111111111111';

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

async function clearCart(token) {
  const r = await req('DELETE', '/cart/', { token });
  if (r.status >= 400 && r.status !== 404) {
    throw new Error(`cart clear failed ${r.status}: ${JSON.stringify(r.json)}`);
  }
  return r.status;
}

async function token() {
  const r = await req('POST', '/auth/dev-login', { body: { userId: SEED_BUYER, role: 'buyer' } });
  if (r.status !== 200) throw new Error(`dev-login failed ${r.status}`);
  return r.json.token;
}

async function main() {
  try {
    const h = await fetch(`${API}/health`);
    if (!h.ok) throw new Error('health');
  } catch {
    console.error(`pins fixture: backend not reachable at ${API}`);
    process.exit(2);
  }

  const [cmd, arg] = process.argv.slice(2);
  const t = await token();

  if (cmd === 'snapshot') {
    const r = await req('GET', '/cart/pins', { token: t });
    if (r.status !== 200) throw new Error(`snapshot failed ${r.status}`);
    console.log(JSON.stringify(r.json.items ?? []));
  } else if (cmd === 'clear') {
    const r = await req('DELETE', '/cart/pins', { token: t });
    if (r.status >= 400) throw new Error(`clear failed ${r.status}: ${JSON.stringify(r.json)}`);
    console.log(JSON.stringify({ ok: true, cmd }));
  } else if (cmd === 'seed-cart') {
    await clearCart(t);
    const r = await req('POST', '/cart/items', {
      token: t,
      body: { storeId: '22222222-2222-4222-8222-222222222222', productId: '33333333-3333-4333-8333-333333333333', quantity: 1 },
    });
    if (r.status >= 400) throw new Error(`seed-cart failed ${r.status}: ${JSON.stringify(r.json)}`);
    console.log(JSON.stringify({ ok: true, cmd }));
  } else if (cmd === 'restore') {
    const items = JSON.parse(arg ?? '[]');
    for (const p of items) {
      const r = await req('POST', '/cart/pins', {
        token: t,
        body: {
          lat: Number(p.lat),
          lng: Number(p.lng),
          ...(p.label ? { label: p.label } : {}),
          ...(p.citySlug ? { citySlug: p.citySlug } : {}),
        },
      });
      if (r.status >= 400) throw new Error(`restore failed ${r.status}: ${JSON.stringify(r.json)}`);
    }
    console.log(JSON.stringify({ ok: true, cmd, restored: items.length }));
  } else {
    console.error('usage: pins.mjs <snapshot|clear|restore \'<json>\'>');
    process.exit(64);
  }
}

main().catch((err) => {
  console.error(`pins fixture: ${err.message}`);
  process.exit(1);
});
