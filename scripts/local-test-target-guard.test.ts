import { describe, expect, it } from 'vitest';
import { assertLocalTestTarget } from './local-test-target-guard.mjs';

describe('buyer E2E target guard', () => {
  it('allows local development endpoints including emulator host mapping', () => {
    for (const url of [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://127.10.0.1:3000',
      'http://[::1]:3000',
      'http://10.0.2.2:3000',
      'http://monolith:3000',
    ]) {
      expect(() => assertLocalTestTarget(url, 'API_URL', {})).not.toThrow();
    }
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

  it('blocks all targets when NODE_ENV is production', () => {
    expect(() => assertLocalTestTarget('http://localhost:3000', 'API_URL', {
      NODE_ENV: 'production',
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/NODE_ENV=production/);
    expect(() => assertLocalTestTarget('https://staging.example.test', 'API_URL', {
      NODE_ENV: 'production',
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/NODE_ENV=production/);
  });

  it('blocks documented production Faltu hosts even with remote opt-in', () => {
    expect(() => assertLocalTestTarget('https://api.faltu.com', 'API_URL', {
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).toThrow(/production hosts/);
  });

  it('requires explicit opt-in for remote test endpoints', () => {
    expect(() => assertLocalTestTarget('https://staging.example.test', 'API_URL', {}))
      .toThrow(/ALLOW_REMOTE_E2E_TARGETS=yes/);
    expect(() => assertLocalTestTarget('https://staging.example.test', 'API_URL', {
      ALLOW_REMOTE_E2E_TARGETS: 'yes',
    })).not.toThrow();
  });

  it('rejects malformed, unsupported and non-HTTP targets', () => {
    expect(() => assertLocalTestTarget('not-a-url', 'API_URL', {})).toThrow(/URL is invalid/);
    expect(() => assertLocalTestTarget('ftp://localhost/file', 'API_URL', {})).toThrow(/only HTTP\(S\)/);
    expect(() => assertLocalTestTarget('redis://localhost:6379', 'API_URL', {})).toThrow(/only HTTP\(S\)/);
  });
});
