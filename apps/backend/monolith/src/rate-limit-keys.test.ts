import { describe, it, expect } from 'vitest';
import type { Request } from 'express';
import {
  ipKey,
  userIdKey,
  riderIdKey,
  adminKey,
  supportKey,
  webhookKey,
  deviceKey,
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

  it('supportKey allows support and admin, scoped', () => {
    expect(supportKey(req({ user: { sub: 's1', role: 'support' } }))).toBe('support:s1');
    expect(supportKey(req({ user: { sub: 'a1', role: 'admin' } }))).toBe('support:a1');
    expect(supportKey(req({ user: { sub: 'u1', role: 'buyer' } }))).toBe('1.2.3.4');
  });

  it('webhookKey keys on provider header, then user-agent, then unknown', () => {
    expect(webhookKey(req({ headers: { 'x-webhook-provider': 'razorpay' } }))).toBe('webhook:razorpay');
    expect(webhookKey(req({ headers: { 'user-agent': 'curl/8' } }))).toBe('webhook:curl/8');
    expect(webhookKey(req())).toBe('webhook:unknown');
  });

  it('deviceKey scopes device id by user or anon', () => {
    expect(deviceKey(req({ headers: { 'x-device-id': 'dev1' } }))).toBe('device:anon:dev1');
    expect(deviceKey(req({ headers: { 'x-device-id': 'dev1' }, user: { sub: 'u1', role: 'buyer' } }))).toBe(
      'device:u1:dev1',
    );
    expect(deviceKey(req())).toBe('device:anon:1.2.3.4');
  });
});