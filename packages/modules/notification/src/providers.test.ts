import { describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { fcmPushProvider, webhookChannelProvider, createChannelProviders, deliverChannels } from './providers.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

const SA = {
  project_id: 'werone-dev',
  client_email: 'svc@werone-dev.iam.gserviceaccount.com',
  private_key: privateKey,
};

describe('notification providers', () => {
  it('fcm push mints bearer and sends message', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok123' }) })
      .mockResolvedValueOnce({ ok: true });
    const p = fcmPushProvider({
      serviceAccount: SA,
      fetchImpl,
      deviceToken: 'devtok',
    });
    const res = await p.send({ userId: 'u1', title: 'T', body: 'B', data: { orderId: 'o1' } });
    expect(res).toEqual({ channel: 'push', ok: true });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://oauth2.googleapis.com/token',
      expect.any(Object),
    );
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://fcm.googleapis.com/v1/projects/werone-dev/messages:send',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer tok123' }),
        body: expect.stringContaining('"token":"devtok"'),
      }),
    );
  });

  it('fcm push fails soft when no device token', async () => {
    const p = fcmPushProvider({
      serviceAccount: SA,
      fetchImpl: vi.fn(),
      getDeviceToken: async () => null,
    });
    const res = await p.send({ userId: 'u1', title: 'T', body: 'B', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('no_device_token');
  });

  it('fcm push resolves the device token for the actual userId', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 't' }) })
      .mockResolvedValueOnce({ ok: true });
    const getDeviceToken = vi.fn().mockResolvedValue('tok-u7');
    const p = fcmPushProvider({ serviceAccount: SA, fetchImpl, getDeviceToken });
    await p.send({ userId: 'u7', title: 'T', body: 'B', data: {} });
    expect(getDeviceToken).toHaveBeenCalledWith('u7');
    expect(fetchImpl).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ body: expect.stringContaining('"token":"tok-u7"') }),
    );
  });

  it('deliverChannels dedupes by key via SETNX (second call skipped)', async () => {
    const seen = new Set<string>();
    const kv = {
      setNx: async (k: string, _v: string) => (seen.has(k) ? false : (seen.add(k), true)),
    };
    const provider = {
      channel: 'push' as const,
      send: vi.fn().mockResolvedValue({ channel: 'push' as const, ok: true }),
    };
    const input = { userId: 'u1', title: 'T', body: 'B', data: {} };
    await deliverChannels(input, [provider], { key: 'n-1', kv });
    await deliverChannels(input, [provider], { key: 'n-1', kv });
    expect(provider.send).toHaveBeenCalledTimes(1);
  });

  it('fcm push fails soft on gateway error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    const p = fcmPushProvider({ serviceAccount: SA, fetchImpl, deviceToken: 'd' });
    const res = await p.send({ userId: 'u1', title: 'T', body: 'B', data: {} });
    expect(res.ok).toBe(false);
  });

  it('webhook channel provider POSTs and reports status', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    const p = webhookChannelProvider('sms', 'https://sms.example/send', { fetchImpl });
    const res = await p.send({ userId: 'u1', title: 'OTP', body: '1234', data: {} });
    expect(res.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://sms.example/send',
      expect.objectContaining({ body: expect.stringContaining('"to":"u1"') }),
    );
  });

  it('webhook channel fails soft on network error', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const p = webhookChannelProvider('email', 'https://x/send', { fetchImpl });
    const res = await p.send({ userId: 'u1', title: 'T', body: 'B', data: {} });
    expect(res.ok).toBe(false);
  });

  it('createChannelProviders env wiring (no env → console fallbacks)', () => {
    const ps = createChannelProviders({});
    expect(ps.map((p) => p.channel)).toEqual(['push', 'sms', 'email']);
  });

  it('createChannelProviders uses webhook URLs when set', () => {
    const ps = createChannelProviders({
      SMS_WEBHOOK_URL: 'https://sms/send',
      EMAIL_WEBHOOK_URL: 'https://mail/send',
    });
    expect(ps.find((p) => p.channel === 'sms')?.send).toBeDefined();
    expect(ps.find((p) => p.channel === 'email')?.send).toBeDefined();
  });
});
