import { describe, expect, it } from 'vitest';
import { assertLocalTestTarget } from './local-test-target-guard.mjs';

describe('local test target guard', () => {
  it('allows local API and websocket endpoints', () => {
    expect(() => assertLocalTestTarget('http://localhost:3000', 'API_URL', {})).not.toThrow();
    expect(() => assertLocalTestTarget('ws://127.0.0.1:3001', 'WS_URL', {})).not.toThrow();
    expect(() => assertLocalTestTarget('http://10.0.2.2:3000', 'API_URL', {})).not.toThrow();
    expect(() => assertLocalTestTarget('redis://localhost:6379', 'REDIS_URL', {})).not.toThrow();
  });

  it('always blocks production', () => {
    expect(() => assertLocalTestTarget('http://localhost:3000', 'API_URL', { NODE_ENV: 'production', ALLOW_REMOTE_E2E_TARGETS: 'yes' })).toThrow(/NODE_ENV=production/);
    expect(() => assertLocalTestTarget('https://api.example.test', 'API_URL', { NODE_ENV: 'production', ALLOW_REMOTE_E2E_TARGETS: 'yes' })).toThrow(/NODE_ENV=production/);
  });

  it('requires an explicit opt-in for remote staging endpoints', () => {
    expect(() => assertLocalTestTarget('https://staging.example.test', 'API_URL', {})).toThrow(/ALLOW_REMOTE_E2E_TARGETS=yes/);
    expect(() => assertLocalTestTarget('wss://staging.example.test', 'WS_URL', { ALLOW_REMOTE_E2E_TARGETS: 'yes' })).not.toThrow();
    expect(() => assertLocalTestTarget('rediss://cache.example.test:6380', 'REDIS_URL', {})).toThrow(/ALLOW_REMOTE_E2E_TARGETS=yes/);
  });

  it('rejects malformed and unsupported target URLs', () => {
    expect(() => assertLocalTestTarget('not-a-url', 'API_URL', {})).toThrow(/URL is invalid/);
    expect(() => assertLocalTestTarget('ftp://localhost/file', 'API_URL', {})).toThrow(/HTTP\(S\), WS\(S\), and Redis/);
  });
});
