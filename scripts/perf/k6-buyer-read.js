import http from 'k6/http';
import { check } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const BARE_ORIGIN = /^(https?):\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::(\d+))?\/?$/i;

export const options = {
  vus: 5,
  duration: '20s',
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'max'],
  thresholds: {
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
    buyer_health_ok: ['rate==1'],
    buyer_orders_ok: ['rate==1'],
  },
};

const healthLatency = new Trend('buyer_health_latency', true);
const ordersLatency = new Trend('buyer_orders_latency', true);
const healthOkRate = new Rate('buyer_health_ok');
const ordersOkRate = new Rate('buyer_orders_ok');

function validateBase(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error('BASE is required, e.g. http://127.0.0.1:3000');
  }
  const match = BARE_ORIGIN.exec(raw.trim());
  if (!match) {
    throw new Error('BASE must be an explicit HTTP(S) origin without credentials, path, query or hash');
  }
  const protocol = match[1].toLowerCase();
  const host = match[2].toLowerCase();
  if (LOCAL_HOSTS.indexOf(host) === -1) {
    throw new Error(`BASE host ${host} is not allowed; use a loopback target (localhost, 127.0.0.1 or [::1])`);
  }
  const port = match[3];
  if (port !== undefined) {
    const n = Number(port);
    if (!Number.isInteger(n) || n < 1 || n > 65535) {
      throw new Error('BASE port must be between 1 and 65535');
    }
  }
  return `${protocol}://${host}${port === undefined ? '' : `:${port}`}`;
}

const BASE = validateBase(__ENV.BASE);

function parseJson(res) {
  try {
    return res.json();
  } catch (_) {
    return null;
  }
}

function isHealthyPayload(body) {
  return Boolean(
    body &&
      typeof body === 'object' &&
      body.status === 'ok' &&
      body.checks &&
      typeof body.checks === 'object' &&
      body.checks.database === 'ok' &&
      body.checks.redis === 'ok',
  );
}

function isOrdersPayload(body) {
  return Array.isArray(body) && body.every((order) => order && typeof order.id === 'string');
}

export function setup() {
  const res = http.post(
    `${BASE}/auth/dev-login`,
    JSON.stringify({ userId: '11111111-1111-4111-8111-111111111111' }),
    { headers: { 'Content-Type': 'application/json' }, redirects: 0 },
  );
  const body = parseJson(res);
  const token = body && typeof body.token === 'string' ? body.token.trim() : '';
  if (res.status !== 200 || token === '') {
    throw new Error(`dev-login failed: HTTP ${res.status}${token === '' ? ' with no token' : ''}`);
  }
  return { token };
}

export default function (data) {
  const health = http.get(`${BASE}/health`, {
    redirects: 0,
    tags: { route: 'health' },
  });
  healthLatency.add(health.timings.duration);
  const healthOk = check(health, {
    'health 200': (r) => r.status === 200,
    'health payload': () => isHealthyPayload(parseJson(health)),
  });
  healthOkRate.add(healthOk);

  const orders = http.get(`${BASE}/orders`, {
    headers: { Authorization: `Bearer ${data.token}` },
    redirects: 0,
    tags: { route: 'orders' },
  });
  ordersLatency.add(orders.timings.duration);
  const ordersOk = check(orders, {
    'orders 200': (r) => r.status === 200,
    'orders payload': () => isOrdersPayload(parseJson(orders)),
  });
  ordersOkRate.add(ordersOk);
}
