import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: 5,
  duration: '20s',
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'max'],
  thresholds: {
    http_req_failed: ['rate<0.01'],
  },
};

const BASE = __ENV.BASE;

export function setup() {
  const res = http.post(
    `${BASE}/auth/dev-login`,
    JSON.stringify({ userId: '11111111-1111-4111-8111-111111111111' }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(res, { 'dev-login 200': (r) => r.status === 200 });
  return { token: res.json('token') };
}

export default function (data) {
  const auth = { headers: { Authorization: `Bearer ${data.token}` } };
  check(http.get(`${BASE}/health`), { 'health 200': (r) => r.status === 200 });
  check(http.get(`${BASE}/orders`, auth), { 'orders 200': (r) => r.status === 200 });
  check(http.get(`${BASE}/openapi.json`), { 'openapi 200': (r) => r.status === 200 });
}
