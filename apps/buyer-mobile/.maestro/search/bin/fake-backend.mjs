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
 * The dev-login token is only parsed by the fixture runner; no auth verifier
 * runs while this fake is serving requests. It returns a sentinel, not a JWT.
 */
import http from 'node:http';

const MODE = process.argv[2];
if (MODE !== 'destroy' && MODE !== 'hold') {
  console.error('usage: fake-backend.mjs <destroy|hold>');
  process.exit(64);
}

const PORT = 3000;
// No signing key is needed: this stub only satisfies fixture preflight.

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
            token: 'fake-backend-session-stub',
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
