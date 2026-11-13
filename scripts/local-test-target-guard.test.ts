import { describe, expect, it } from 'vitest';
import { assertLocalTestTarget } from './local-test-target-guard.mjs';

describe('local test target guard', () => {
  it('allows local API, websocket, and redis endpoints', () => {
    for (const [url, label] of [
      ['http://localhost:3000', 'API_URL'],
      ['ws://127.0.0.1:3001', 'WS_URL'],
      ['http://127.10.0.1:3000', 'API_URL'],
      ['http://[::1]:3000', 'API_URL'],
      ['http://10.0.2.2:3000', 'API_URL'],
      ['http://monolith:3000', 'API_URL'],
      ['redis://localhost:6379', 'REDIS_URL'],
    ] as const) {
      expect(() => assertLocalTestTarget(url, label, {})).not.toThrow();
    }
  });

  it('always blocks production', () => {
    expect(() => assertLocalTestTarget('http://localhost:3000', 'API_URL', { NODE_ENV: 'production', ALLOW_REMOTE_E2E_TARGETS: 'yes' })).toThrow(/NODE_ENV=production/);
    expect(() => assertLocalTestTarget('https://staging.example.test', 'API_URL', { NODE_ENV: 'production', ALLOW_REMOTE_E2E_TARGETS: 'yes' })).toThrow(/NODE_ENV=production/);
  });

  it('requires an explicit opt-in for remote staging endpoints', () => {
    expect(() => assertLocalTestTarget('https://staging.example.test', 'API_URL', {})).toThrow(/ALLOW_REMOTE_E2E_TARGETS=yes/);
    expect(() => assertLocalTestTarget('wss://staging.example.test', 'WS_URL', { ALLOW_REMOTE_E2E_TARGETS: 'yes' })).not.toThrow();
    expect(() => assertLocalTestTarget('rediss://cache.example.test:6380', 'REDIS_URL', {})).toThrow(/ALLOW_REMOTE_E2E_TARGETS=yes/);
    expect(() => assertLocalTestTarget('rediss://cache.example.test:6380', 'REDIS_URL', { ALLOW_REMOTE_E2E_TARGETS: 'yes' })).not.toThrow();
  });

  it('does not allow hostnames that merely begin with 127', () => {
    expect(() => assertLocalTestTarget('https://127.attacker.example', 'API_URL', {}))
      .toThrow(/ALLOW_REMOTE_E2E_TARGETS=yes/);
  });

  it('blocks trailing-dot Faltu production host aliases', () => {
    expect(() => assertLocalTestTarget('https://api.faltu.com.', 'API_URL', {
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/production hosts/);
  });

  it('blocks documented production Faltu hosts even with remote opt-in', () => {
    expect(() => assertLocalTestTarget('https://api.faltu.com', 'API_URL', {
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/production hosts/);
  });

  it('rejects malformed and unsupported target URLs', () => {
    expect(() => assertLocalTestTarget('not-a-url', 'API_URL', {})).toThrow(/URL is invalid/);
    expect(() => assertLocalTestTarget('ftp://localhost/file', 'API_URL', {})).toThrow(/HTTP\(S\), WS\(S\), and Redis/);
  });
});
