#!/usr/bin/env node
/**
 * Grocery stock fixture — shrink a product's AVAILABLE stock to an exact target
 * for the grocery and cart stock scenarios.
 *
 *   node stock.mjs capture <productId>            # print { available }
 *   node stock.mjs set <productId> <target>       # available := target (shrink only)
 *   node stock.mjs undo <productId> <qty>         # release a previous set (HARD → AVAILABLE)
 *
 * Shrink-only by design: set() reserves (AVAILABLE → HARD) and wrappers
 * undo() the exact same qty — the stock pool returns to its original shape.
 * If concurrent holds already dropped available below the target the fixture
 * aborts (exit 3) instead of inventing stock (no restock path).
 *
 * Requires monolith with AUTH_DEV_LOGIN=1 and an existing admin user
 * (canManageStore: role=admin always passes).
 */

import { assertLocalTestTarget } from '../../../../scripts/local-test-target-guard.mjs';

const API = process.env.API_URL ?? process.env.E2E_API_BASE ?? 'http://localhost:3000';
assertLocalTestTarget(API, 'API_URL');
const STORE = '22222222-2222-4222-8222-222222222222'; // prisma seed store
const ADMIN = '99999999-9999-4999-8999-999999999999'; // prisma seed admin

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

async function adminToken() {
  const r = await req('POST', '/auth/dev-login', { body: { userId: ADMIN, role: 'admin' } });
  if (r.status !== 200) {
    throw new Error(`admin dev-login failed ${r.status}: ${JSON.stringify(r.json)}`);
  }
  return r.json.token;
}

async function getAvailable(token, productId) {
  const r = await req('GET', `/inventory/${STORE}/${productId}`, { token });
  if (r.status !== 200 || !Number.isSafeInteger(r.json?.available) || r.json.available < 0) {
    throw new Error(`invalid stock level response (HTTP ${r.status})`);
  }
  return r.json.available;
}

async function main() {
  const [cmd, productId, arg] = process.argv.slice(2);
  if (!cmd || !productId) {
    console.error('usage: stock.mjs <capture|set|undo> <productId> [target|qty]');
    process.exit(64);
  }
  const token = await adminToken();

  if (cmd === 'capture') {
    console.log(JSON.stringify({ productId, available: await getAvailable(token, productId) }));
    return;
  }
  if (cmd === 'set') {
    const target = Number(arg);
    if (!Number.isInteger(target) || target < 0) {
      console.error(`invalid target: ${arg}`);
      process.exit(64);
    }
    const current = await getAvailable(token, productId);
    const delta = current - target; // qty to reserve
    if (delta === 0) {
      console.log(JSON.stringify({ ok: true, productId, before: current, target, reserved: 0 }));
      return;
    }
    if (delta < 0) {
      console.error(
        `stock fixture: available ${current} < target ${target} (concurrent holds?) — refusing to invent stock`,
      );
      process.exit(3);
    }
    const r = await req('POST', `/inventory/${STORE}/reserve`, {
      token,
      body: { lines: [{ productId, quantity: delta }] },
    });
    if (r.status !== 200 || r.json?.success !== true) {
      throw new Error(`reserve unconfirmed (HTTP ${r.status})`);
    }
    // Report the confirmed delta before another read can fail. The wrapper
    // installs its cleanup trap before checking the resulting availability.
    console.log(JSON.stringify({ ok: true, productId, before: current, target, reserved: delta }));
    return;
  }
  if (cmd === 'undo') {
    const qty = Number(arg);
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      console.error(`invalid qty: ${arg}`);
      process.exit(64);
    }
    const r = await req('POST', `/inventory/${STORE}/release`, {
      token,
      body: { lines: [{ productId, quantity: qty }] },
    });
    if (r.status !== 200 || r.json?.success !== true) {
      throw new Error(`release unconfirmed (HTTP ${r.status})`);
    }
    console.log(JSON.stringify({ ok: true, productId, released: qty }));
    return;
  }
  console.error(`unknown cmd: ${cmd}`);
  process.exit(64);
}

main().catch((err) => {
  console.error(`stock fixture: ${err.message}`);
  process.exit(1);
});
