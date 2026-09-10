import { describe, it, expect } from 'vitest';
import { authGate } from './auth-gate.js';

describe('auth gate', () => {
  it('returns no_token copy when no token is present', () => {
    const v = authGate(() => null);
    expect(v.state.kind).toBe('unknown');
    expect(v.title).toMatch(/sign in/i);
    expect(v.cta).toBe('Sign in');
    expect(v.statusText).toBe('Sign in required');
  });

  it('returns expired copy once the expiry has passed', () => {
    const v = authGate(() => 'tok', Date.now() - 1000);
    expect(v.state.kind).toBe('expired');
    expect(v.title).toMatch(/session expired/i);
    expect(v.cta).toBe('Sign in again');
  });

  it('returns ready with empty chrome when the token is still valid', () => {
    const v = authGate(() => 'tok', Date.now() + 60_000);
    expect(v.state.kind).toBe('ready');
    expect(v.title).toBe('');
    expect(v.statusText).toBe('Signed in');
  });

  it('treats an empty string the same as no token', () => {
    const v = authGate(() => '');
    expect(v.state.kind).toBe('unknown');
  });
});
