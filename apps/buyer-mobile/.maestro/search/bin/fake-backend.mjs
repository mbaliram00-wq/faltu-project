#!/usr/bin/env node
/**
 * Fake buyer backend for search E2E network-break flows.
 *
 * Binds :3000 while the real `monolith` container is stopped, so
 * scripts/e2e-buyer.sh preflight (`GET /health`) and fixtures
 * (`POST /auth/dev-login`, `DELETE /cart/`) still pass and every OTHER agent
 * queues on the e2e lock instead of dying on preflight.
 *
 *   node fake-backend.mjs destroy   # other routes: socket destroyed (fast failure)
 *   node fake-backend.mjs hold      # other routes: request held open (slow / no response)
 *
 * Held sockets are reset when the process exits, which is exactly what the
 * flows observe when the wrapper restores the real backend.
 *
 * Dev login signs the requested UUID-v4 buyer ID with the same effective
 * local-only key as the restored monolith, so isolated E2E identities survive
 * the outage/recovery boundary.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const MODE = process.argv[2];
if (MODE !== 'destroy' && MODE !== 'hold') {
  console.error('usage: fake-backend.mjs <destroy|hold>');
  process.exit(64);
}

const PORT = 3000;
// Use the exact resolved local Compose secret so the restored monolith accepts
// the fixture token. Never duplicate the shared secret in this source file.
const SECRET = process.env.OTP_HMAC_SECRET;
if (typeof SECRET !== 'string' || SECRET.length < 32) {
  console.error('fake-backend requires the resolved local OTP_HMAC_SECRET (min 32 chars).');
  process.exit(78);
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
function signToken(sub, role) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ sub, role, iat: now, exp: now + 86400 });
  const sig = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

const isWhitelisted = (url) =>
  url === '/health' ||
  url.startsWith('/auth/dev-login') ||
  url.startsWith('/cart');

const held = new Set();

const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} whitelist=${isWhitelisted(req.url ?? '/')}`);
  if (isWhitelisted(url)) {
    if (url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"status":"ok"}');
      return;
    }
    if (url.startsWith('/auth/dev-login')) {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        let input;
        try {
          input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end('{"error":"invalid dev-login payload"}');
          return;
        }
        const userId = typeof input?.userId === 'string' ? input.userId.trim() : '';
        const isBuyerUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId);
        if (!isBuyerUuid || input?.role !== 'buyer') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end('{"error":"buyer UUID v4 required"}');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          token: signToken(userId, 'buyer'),
          userId,
          role: 'buyer',
          storeId: null,
        }));
      });
      return;
    }
    // /cart — fixtures only check the status code.
    req.on('data', () => {});
    req.on('end', () => {
      res.writeHead(204);
      res.end();
    });
    return;
  }

  if (MODE === 'destroy') {
    req.socket.destroy();
    return;
  }
  // hold: never respond; keep the socket open until process exit.
  held.add(req.socket);
  req.socket.on('close', () => held.delete(req.socket));
});

server.listen(PORT, () => {
  console.log(`fake-backend listening :${PORT} mode=${MODE}`);
});

const shutdown = () => {
  for (const s of held) s.destroy();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
