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
 * The dev-login token is NOT verified anywhere while the fake runs — fixtures
 * only JSON.parse() it. Signature is real HS256 anyway for realism.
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
      req.on('data', () => {});
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            token: signToken('11111111-1111-4111-8111-111111111111', 'buyer'),
            userId: '11111111-1111-4111-8111-111111111111',
            role: 'buyer',
            storeId: null,
          }),
        );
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
