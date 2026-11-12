import { describe, expect, it } from 'vitest';
import { assertLocalTestTarget } from './local-test-target-guard.mjs';

describe('local test target guard', () => {
  it('allows local API, websocket, emulator and Redis targets', () => {
    for (const [url, label] of [
      ['http://localhost:3000', 'API_URL'],
      ['ws://127.0.0.1:3001', 'WS_URL'],
      ['http://127.0.0.2:3000', 'API_URL'],
      ['http://10.0.2.2:3000', 'API_URL'],
      ['http://host.docker.internal:3000', 'API_URL'],
      ['http://monolith:3000', 'API_URL'],
      ['redis://localhost:6379', 'REDIS_URL'],
      ['rediss://[::1]:6380', 'REDIS_URL'],
    ]) {
      expect(() => assertLocalTestTarget(url, label, {})).not.toThrow();
    }
  });

  it('always blocks production, including with remote opt-in', () => {
    expect(() => assertLocalTestTarget('http://localhost:3000', 'API_URL', {
      NODE_ENV: 'production',
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/NODE_ENV=production/);
    expect(() => assertLocalTestTarget('https://staging.example.test', 'API_URL', {
      NODE_ENV: 'production',
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/NODE_ENV=production/);
  });

  it('requires explicit opt-in for remote staging endpoints', () => {
    expect(() => assertLocalTestTarget('https://staging.example.test', 'API_URL', {}))
      .toThrow(/ALLOW_REMOTE_E2E_TARGETS=yes/);
    expect(() => assertLocalTestTarget('wss://staging.example.test', 'WS_URL', {
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).not.toThrow();
    expect(() => assertLocalTestTarget('rediss://cache.example.test:6380', 'REDIS_URL', {}))
      .toThrow(/ALLOW_REMOTE_E2E_TARGETS=yes/);
  });

  it('blocks production-like and unlabeled remote hosts even with remote opt-in', () => {
    expect(() => assertLocalTestTarget('https://production.example.com', 'API_URL', {
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/production-like target/);
    expect(() => assertLocalTestTarget('https://api.example.com', 'API_URL', {
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/environment label/);
    expect(() => assertLocalTestTarget('https://e2e.api.example.com', 'API_URL', {
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).not.toThrow();
  });

  it('rejects malformed, unsupported and credential-bearing targets', () => {
    expect(() => assertLocalTestTarget('not-a-url', 'API_URL', {})).toThrow(/URL is invalid/);
    expect(() => assertLocalTestTarget('ftp://localhost/file', 'API_URL', {})).toThrow(/HTTP\(S\), WS\(S\), and Redis/);
    expect(() => assertLocalTestTarget('http://user:pass@localhost:3000', 'API_URL', {}))
      .toThrow(/credentials/);
    expect(() => assertLocalTestTarget('http://localhost:3000?token=secret', 'API_URL', {}))
      .toThrow(/query strings/);
  });
});
