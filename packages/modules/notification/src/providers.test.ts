import { describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { fcmPushProvider, webhookChannelProvider, createChannelProviders, deliverChannels, isQuietHour, filterChannelsFor } from './providers.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

const SA = {
  project_id: 'faltu-dev',
  client_email: 'svc@faltu-dev.iam.gserviceaccount.com',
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
      'https://fcm.googleapis.com/v1/projects/faltu-dev/messages:send',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer tok123' }),
        body: expect.stringContaining('"token":"devtok"'),
      }),
    );
  });

  it('fcm push carries android high priority when requested (A4.4)', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok123' }) })
      .mockResolvedValueOnce({ ok: true });
    const p = fcmPushProvider({
      serviceAccount: SA,
      fetchImpl,
      deviceToken: 'devtok',
    });
    await p.send({ userId: 'u1', title: 'T', body: 'B', data: {}, priority: 'high' });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://fcm.googleapis.com/v1/projects/faltu-dev/messages:send',
      expect.objectContaining({
        body: expect.stringContaining('"android":{"priority":"high"}'),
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

  it('fcm push prunes the device token on UNREGISTERED (v1 error body)', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({ error: { status: 'UNREGISTERED' } }),
      });
    const onTokenInvalid = vi.fn().mockResolvedValue(undefined);
    const p = fcmPushProvider({ serviceAccount: SA, fetchImpl, deviceToken: 'd', onTokenInvalid });
    const res = await p.send({ userId: 'u1', title: 'T', body: 'B', data: {} });
    expect(res).toEqual({ channel: 'push', ok: false, error: 'unregistered_token' });
    expect(onTokenInvalid).toHaveBeenCalledWith('u1', 'd');
  });

  it('fcm push prunes on the registration-token-not-registered detail code', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) })
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({
          error: {
            status: 'INVALID_ARGUMENT',
            details: [{ '@type': 'type.googleapis.com/google.rpc.errorinfo', errorCode: 'messaging/registration-token-not-registered' }],
          },
        }),
      });
    const onTokenInvalid = vi.fn().mockResolvedValue(undefined);
    const p = fcmPushProvider({ serviceAccount: SA, fetchImpl, deviceToken: 'd', onTokenInvalid });
    const res = await p.send({ userId: 'u1', title: 'T', body: 'B', data: {} });
    expect(res.error).toBe('unregistered_token');
    expect(onTokenInvalid).toHaveBeenCalledTimes(1);
  });

  it('fcm push keeps a token mapped when the error is not credential-shaped', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) })
      .mockResolvedValueOnce({ ok: false, status: 500 }); // no JSON body → sender error
    const onTokenInvalid = vi.fn();
    const p = fcmPushProvider({ serviceAccount: SA, fetchImpl, deviceToken: 'd', onTokenInvalid });
    const res = await p.send({ userId: 'u1', title: 'T', body: 'B', data: {} });
    expect(res.ok).toBe(false);
    expect(onTokenInvalid).not.toHaveBeenCalled();
  });

  it('deliverChannels retries a transient failure once and reports attempts', async () => {
    const kv = { setNx: async () => true };
    const provider = {
      channel: 'push' as const,
      send: vi
        .fn<(i: unknown) => Promise<{ channel: 'push'; ok: boolean; error?: string }>>()
        .mockResolvedValueOnce({ channel: 'push', ok: false, error: 'fcm 503' })
        .mockResolvedValueOnce({ channel: 'push', ok: true }),
    };
    const sleep = vi.fn().mockResolvedValue(undefined);
    const res = await deliverChannels(
      { userId: 'u1', title: 'T', body: 'B', data: {} },
      [provider],
      { key: 'n-1', kv },
      { attempts: 1, delayMs: 500, sleep },
    );
    expect(res).toEqual([{ channel: 'push', ok: true, attempts: 2 }]);
    expect(sleep).toHaveBeenCalledWith(500);
  });

  it('deliverChannels never retries permanent failures', async () => {
    const kv = { setNx: async () => true };
    const provider = {
      channel: 'push' as const,
      send: vi.fn().mockResolvedValue({ channel: 'push', ok: false, error: 'fcm 401' }),
    };
    const res = await deliverChannels(
      { userId: 'u1', title: 'T', body: 'B', data: {} },
      [provider],
      { key: 'n-1', kv },
      { attempts: 1, delayMs: 500, sleep: vi.fn() },
    );
    expect(res).toEqual([{ channel: 'push', ok: false, error: 'fcm 401' }]);
    expect(provider.send).toHaveBeenCalledTimes(1);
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

describe('quiet hours & preference filter', () => {
  const ist = 'Asia/Kolkata';
  const istTime = (iso: string) => new Date(iso);

  it('isQuietHour: within window (start < end)', () => {
    expect(isQuietHour('22:00', '06:00', ist, istTime('2026-08-07T23:00:00Z'))).toBe(true); // 04:30 IST
    expect(isQuietHour('16:00', '17:00', ist, istTime('2026-08-07T11:00:00Z'))).toBe(true); // 16:30 IST
  });

  it('isQuietHour: outside window', () => {
    expect(isQuietHour('17:00', '18:00', ist, istTime('2026-08-07T11:00:00Z'))).toBe(false); // 16:30 IST
    expect(isQuietHour('22:00', '06:00', ist, istTime('2026-08-07T11:00:00Z'))).toBe(false); // 16:30 IST
    expect(isQuietHour('22:00', '06:00', ist, istTime('2026-08-07T23:00:00Z'))).toBe(true); // overnight wraps: 04:30 IST
  });

  it('isQuietHour: null/equal times = no window', () => {
    expect(isQuietHour(null, null, ist, istTime('2026-08-07T23:00:00Z'))).toBe(false);
    expect(isQuietHour('22:00', '22:00', ist, istTime('2026-08-07T23:00:00Z'))).toBe(false);
    expect(isQuietHour('22:00', null, ist, istTime('2026-08-07T23:00:00Z'))).toBe(false);
  });

  it('filterChannelsFor drops disabled channels, all in quiet hours', () => {
    const providers = ['push', 'sms', 'email'].map((channel) => ({
      channel: channel as 'push' | 'sms' | 'email',
      send: async () => ({ channel: channel as 'push' | 'sms' | 'email', ok: true }),
    }));
    const prefs = {
      channels: { push: true, sms: false, email: true },
      quietStart: null,
      quietEnd: null,
      timezone: ist,
    };
    const kept = filterChannelsFor(providers, prefs, istTime('2026-08-07T11:00:00Z'));
    expect(kept.map((p) => p.channel)).toEqual(['push', 'email']);
    const quiet = filterChannelsFor(
      providers,
      { ...prefs, quietStart: '22:00', quietEnd: '06:00' },
      istTime('2026-08-07T23:00:00Z'),
    );
    expect(quiet).toEqual([]);
  });
});
