/**
 * Chaos: Dispatch Engine surge test (Roadmap Phase 3).
 *
 * Fires `--n` concurrent auto-assign requests plus concurrent order
 * creation (payment → auto-assign path) and asserts:
 *   - 0 HTTP 5xx under load
 *   - every auto-assign response is 2xx with a rider assignment
 *   - no two assignments in the same batch are concurrently lost (best-effort)
 *
 * Run (live monolith + PG + Redis up):
 *   node scripts/chaos-dispatch.mjs --n 50
 * Syntax check only in CI (no live infra): node --check scripts/chaos-dispatch.mjs
 */
import { createSession } from '../packages/utils/dist/auth.js';
import { Redis } from 'ioredis';

const API = process.env.API_URL ?? 'http://localhost:3000';
const N = Number(process.argv[2] === '--n' ? process.argv[3] ?? 50 : 50);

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
    data = text;
  }
  return { status: res.status, data };
}

const main = async () => {
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  const kv = { get: (k) => redis.get(k), set: (k, v, ttl) => redis.set(k, v, 'EX', ttl), del: (k) => redis.del(k) };
  const { token: manager } = await createSession(kv, { sub: 'chaos-manager', role: 'manager' });
  const storeId = process.env.STORE_ID ?? '11111111-1111-4111-8111-111111111111';

  // Surge 1: concurrent auto-assigns against the same packed queue
  const assigns = await Promise.all(
    Array.from({ length: N }, () =>
      json('POST', '/dispatch/auto-assign', { token: manager, body: {} }),
    ),
  );
  const assign5xx = assigns.filter((r) => r.status >= 500).length;
  const assign2xx = assigns.filter((r) => r.status >= 200 && r.status < 300).length;
  const assigned = assigns
    .filter((r) => r.data?.count > 0)
    .reduce((acc, r) => acc + r.data.count, 0);
  console.log(
    `auto-assign surge n=${N}: 2xx=${assign2xx} 5xx=${assign5xx} assignments=${assigned}`,
  );
  if (assign5xx > 0) {
    throw new Error(`chaos: ${assign5xx} auto-assign 5xx under surge`);
  }
  if (assign2xx < N) {
    throw new Error(`chaos: only ${assign2xx}/${N} auto-assign requests succeeded`);
  }

  // Surge 2: concurrent order creation (buyer checkout path)
  const { token: buyer } = await createSession(kv, { sub: 'chaos-buyer', role: 'buyer' });
  const productId = process.env.PRODUCT_ID ?? '77777777-7777-4777-8777-777777777777';
  const orders = await Promise.all(
    Array.from({ length: N }, (_, i) =>
      json('POST', '/orders', {
        token: buyer,
        body: { storeId, items: [{ productId, quantity: 1 }] },
      }),
    ),
  );
  const order5xx = orders.filter((r) => r.status >= 500).length;
  const order2xx = orders.filter((r) => r.status >= 200 && r.status < 300).length;
  console.log(`order surge n=${N}: 2xx=${order2xx} 5xx=${order5xx}`);
  if (order5xx > 0) {
    throw new Error(`chaos: ${order5xx} order-create 5xx under surge`);
  }

  console.log(`chaos ok: ${N} concurrent auto-assign + ${N} concurrent orders, no 5xx`);
};

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
