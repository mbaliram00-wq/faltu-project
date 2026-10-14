#!/usr/bin/env node
/**
 * Stand-in for the monolith while home-error runs.
 *
 * e2e-buyer.sh refuses to start without a reachable API_URL, but the app must
 * NOT reach the real backend: device traffic goes adb reverse → host:3000,
 * which is dead while monolith is stopped. Runner is pointed at this stub
 * (API_URL=:3999) instead — it only needs /health + the fixture calls.
 */
import http from 'node:http';

const send = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(body);
};

http
  .createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, '{"ok":true}');
    if (req.method === 'POST' && req.url.startsWith('/auth/dev-login')) {
      return send(res, 200, '{"token":"e2e-offline-stub"}');
    }
    if (req.method === 'DELETE' && req.url.startsWith('/cart')) return send(res, 200, '{}');
    send(res, 404, '{}');
  })
  .listen(3999, '127.0.0.1', () => console.log('offline API stub :3999'));
