import { describe, it, expect } from 'vitest';
import type { Request } from 'express';
import {
  ipKey,
  userIdKey,
  riderIdKey,
  adminKey,
} from './rate-limit-keys.js';

const req = (over: Record<string, unknown> = {}): Request =>
  ({
    ip: '1.2.3.4',
    headers: {},
    ...over,
  }) as Request;

describe('rate-limit keys', () => {
  it('ipKey falls back to unknown', () => {
    expect(ipKey(req())).toBe('1.2.3.4');
    expect(ipKey(req({ ip: undefined }))).toBe('unknown');
  });

  it('userIdKey prefers auth sub over ip', () => {
    expect(userIdKey(req())).toBe('1.2.3.4');
    expect(userIdKey(req({ user: { sub: 'u1', role: 'buyer' } }))).toBe('u1');
  });

  it('adminKey scopes admins, else ip', () => {
    expect(adminKey(req({ user: { sub: 'u1', role: 'admin' } }))).toBe('admin:u1');
    expect(adminKey(req({ user: { sub: 'u1', role: 'buyer' } }))).toBe('1.2.3.4');
  });
});