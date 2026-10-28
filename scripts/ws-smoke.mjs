#!/usr/bin/env node
/**
 * Stage 1 WebSocket smoke: connect → subscribe user channel → Redis publish → receive.
 * Requires: make dev (ws-gateway :3001 + Redis, built packages).
 * The gateway verifies tokens with its own OTP_HMAC_SECRET — when the gateway runs
 * without OTP_HMAC_SECRET exported, this script falls back to the dev secret
 * 'development-secret-not-for-production', which must match the gateway's.
 *
 *   pnpm ws:smoke
 *   WS_URL=ws://localhost:3001 USER_ID=<uuid> pnpm ws:smoke
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createSession } from '../packages/utils/dist/auth.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(__dirname, '../apps/backend/ws-gateway/package.json'));

const WebSocket = require('ws');
const Redis = require('ioredis');

const WS_URL = process.env.WS_URL ?? 'ws://localhost:3001';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
const USER_ID = process.env.USER_ID ?? '11111111-1111-4111-8111-111111111111';
const CHANNEL = `user:${USER_ID}`;
const TIMEOUT_MS = Number(process.env.WS_SMOKE_TIMEOUT_MS ?? 8000);

if (!process.env.OTP_HMAC_SECRET) {
  process.env.OTP_HMAC_SECRET = 'development-secret-not-for-production';
}

function fail(msg) {
  console.error('\nWS smoke FAILED:', msg);
  console.error('Is ws-gateway up?  make dev  (health :3001)');
  process.exit(1);
}

async function main() {
  // health
  const healthUrl = WS_URL.replace(/^ws/, 'http') + '/health';
  try {
    const r = await fetch(healthUrl);
    const h = await r.json();
    if (!r.ok) fail(`gateway health ${r.status}`);
    console.log('✓ ws-gateway health', h.status, 'connections=', h.connections);
  } catch (e) {
    fail(`cannot reach ${healthUrl}: ${e.message}`);
  }

  const payload = {
    channel: CHANNEL,
    event: 'order.status',
    data: { orderId: 'smoke-order', from: 'IN_TRANSIT', to: 'DELIVERED', smoke: true },
  };

  const _redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true });
  await _redis.connect();
  const _kv = { get: (k) => _redis.get(k), set: (k, v, ttl) => _redis.set(k, v, 'EX', ttl), del: (k) => _redis.del(k) };
  const { token } = await createSession(_kv, { sub: USER_ID, role: 'buyer' });
  await _redis.quit();

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout ${TIMEOUT_MS}ms waiting for event`)), TIMEOUT_MS);
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

      ws.on('open', () => {
        console.log('✓ connected', USER_ID.slice(0, 8) + '…');
        ws.send(JSON.stringify({ type: 'subscribe', channel: CHANNEL }));
        console.log('✓ subscribed', CHANNEL);
        // publish after short delay so subscribe is registered
        setTimeout(() => {
          const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true });
          void redis
            .connect()
            .then(() => redis.publish('ws:broadcast', JSON.stringify(payload)))
            .then((n) => {
              console.log('✓ redis publish ws:broadcast receivers≈', n);
              return redis.quit();
            })
            .catch((e) => {
              clearTimeout(timer);
              ws.close();
              reject(e);
            });
        }, 150);
      });

      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (msg.type === 'connected') return;
        if (msg.event === 'order.status' && msg.channel === CHANNEL) {
          clearTimeout(timer);
          console.log('✓ received event', msg.event, msg.data);
          ws.close();
          resolve(undefined);
        }
      });
    }).catch((e) => {
      clearTimeout(timer);
      reject(e);
    });
  console.log('\nWS smoke OK');
}

main().catch((err) => fail(err.message ?? String(err)));
