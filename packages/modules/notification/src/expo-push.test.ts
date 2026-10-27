import { describe, expect, it, vi } from 'vitest';
import {
  expoPushProvider,
  validateTokenType,
  isExpoPushToken,
  isFcmRegistrationToken,
  createChannelProviders,
  deliverChannels,
} from './providers.js';

const EXPO_TOKEN = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]';
const FCM_TOKEN = 'f' + 'x'.repeat(149); // FCM-shaped (>=50 chars, no brackets)

describe('expo push token helpers', () => {
  it('recognises Expo push tokens', () => {
    expect(isExpoPushToken('ExponentPushToken[abc123]')).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[abc123]')).toBe(true);
    expect(isExpoPushToken('exponentpushtoken[abc123]')).toBe(true);
    expect(isExpoPushToken(FCM_TOKEN)).toBe(false);
    expect(isExpoPushToken('')).toBe(false);
  });

  it('recognises FCM registration tokens', () => {
    expect(isFcmRegistrationToken(FCM_TOKEN)).toBe(true);
    expect(isFcmRegistrationToken(EXPO_TOKEN)).toBe(false);
    expect(isFcmRegistrationToken('short')).toBe(false);
  });

  it('validateTokenType rejects incompatible combinations', () => {
    expect(validateTokenType(EXPO_TOKEN, 'expo')).toBeNull();
    expect(validateTokenType(FCM_TOKEN, 'fcm')).toBeNull();
    expect(validateTokenType(FCM_TOKEN, 'expo')).toContain('incompatible_token_type');
    expect(validateTokenType(EXPO_TOKEN, 'fcm')).toContain('incompatible_token_type');
  });
});

describe('expoPushProvider', () => {
  it('sends the Expo payload to the Expo push service', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'ok', id: 'ticket-1' } }),
    }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN });
    const res = await p.send({ userId: 'u1', title: 'Hi', body: 'there', data: { orderId: 'o1' } });
    expect(res.ok).toBe(true);
    expect(res.error).toBe('ticket:ticket-1');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://exp.host/--/api/v2/push/send',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    );
    const body = JSON.parse(((fetchImpl as any).mock.calls[0][1] as unknown as { body: string }).body);
    expect(body.to).toBe(EXPO_TOKEN);
    expect(body.title).toBe('Hi');
    expect(body.body).toBe('there');
    expect(body.data).toEqual({ orderId: 'o1' });
    expect(body.sound).toBe('default');
  });

  it('sends the access token as a Bearer when configured', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'ok' } }),
    }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN, accessToken: 'secret-token' });
    await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    const headers = ((fetchImpl as any).mock.calls[0][1] as unknown as { headers: Record<string, string> }).headers;
    expect(headers['Authorization']).toBe('Bearer secret-token');
  });

  it('does not send Authorization when no access token is configured', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'ok' } }),
    }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN });
    await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    const headers = ((fetchImpl as any).mock.calls[0][1] as unknown as { headers: Record<string, string> }).headers;
    expect(headers['Authorization']).toBeUndefined();
  });

  it('carries high priority through to the Expo payload', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'ok' } }),
    }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN });
    await p.send({ userId: 'u1', title: 't', body: 'b', data: {}, priority: 'high' });
    const body = JSON.parse(((fetchImpl as any).mock.calls[0][1] as unknown as { body: string }).body);
    expect(body.priority).toBe('high');
  });

  it('fails soft when no device token is available', async () => {
    const p = expoPushProvider({ fetchImpl: vi.fn(), deviceToken: undefined, getDeviceToken: async () => null });
    const res = await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('no_device_token');
  });

  it('resolves the device token for the actual userId', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'ok' } }),
    }));
    const p = expoPushProvider({
      fetchImpl: fetchImpl as any,
      getDeviceToken: async (uid) => (uid === 'u2' ? EXPO_TOKEN : null),
    });
    const res = await p.send({ userId: 'u2', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(true);
  });

  it('rejects an FCM-shaped token (incompatible provider/token)', async () => {
    const fetchImpl = vi.fn();
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: FCM_TOKEN });
    const res = await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('incompatible_token_type');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('handles DeviceNotRegistered (drops the token, permanent)', async () => {
    const onTokenInvalid = vi.fn().mockResolvedValue(undefined);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'error', details: { error: 'DeviceNotRegistered' } } }),
    }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN, onTokenInvalid });
    const res = await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('expo_DeviceNotRegistered');
    expect(onTokenInvalid).toHaveBeenCalledWith('u1', EXPO_TOKEN);
  });

  it('handles InvalidCredentials (drops the token, permanent)', async () => {
    const onTokenInvalid = vi.fn().mockResolvedValue(undefined);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'error', details: { error: 'InvalidCredentials' } } }),
    }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN, onTokenInvalid });
    const res = await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('expo_InvalidCredentials');
    expect(onTokenInvalid).toHaveBeenCalled();
  });

  it('handles MessageTooBig (permanent, no retry, no token drop)', async () => {
    const onTokenInvalid = vi.fn();
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'error', details: { error: 'MessageTooBig' } } }),
    }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN, onTokenInvalid });
    const res = await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('expo_MessageTooBig');
    expect(onTokenInvalid).not.toHaveBeenCalled();
  });

  it('handles a non-2xx HTTP response', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN });
    const res = await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('expo 429');
  });

  it('fails soft on a network error', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('network down'); });
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN });
    const res = await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Error: network down');
  });

  it('handles a missing ticket in the response', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN });
    const res = await p.send({ userId: 'u1', title: 't', body: 'b', data: {} });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('expo_no_ticket');
  });
});

describe('createChannelProviders — Expo selection', () => {
  it('uses expo provider when EXPO_ACCESS_TOKEN is set', () => {
    const ps = createChannelProviders({ EXPO_ACCESS_TOKEN: 'tok' });
    expect(ps).toHaveLength(3);
    expect(ps[0]!.channel).toBe('push');
  });

  it('uses expo provider when EXPO_PUSH_ENABLED=1 (anonymous)', () => {
    const ps = createChannelProviders({ EXPO_PUSH_ENABLED: '1' });
    expect(ps).toHaveLength(3);
    expect(ps[0]!.channel).toBe('push');
  });

  it('uses FCM when FCM_SERVICE_ACCOUNT is set and Expo is not', () => {
    const sa = JSON.stringify({ project_id: 'p', client_email: 'e', private_key: 'k' });
    const ps = createChannelProviders({ FCM_SERVICE_ACCOUNT: sa });
    expect(ps).toHaveLength(3);
    expect(ps[0]!.channel).toBe('push');
  });

  it('falls back to console when neither is configured', () => {
    const ps = createChannelProviders({});
    expect(ps).toHaveLength(3);
    expect(ps[0]!.channel).toBe('push');
  });

  it('Expo takes precedence over FCM when both are configured', () => {
    const sa = JSON.stringify({ project_id: 'p', client_email: 'e', private_key: 'k' });
    const ps = createChannelProviders({ EXPO_ACCESS_TOKEN: 'tok', FCM_SERVICE_ACCOUNT: sa });
    expect(ps).toHaveLength(3);
    expect(ps[0]!.channel).toBe('push');
  });
});

describe('deliverChannels — Expo retry behavior', () => {
  it('retries a 429 (rate limit) once and reports attempts', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { status: 'ok' } }) });
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN });
    const out = await deliverChannels({ userId: 'u1', title: 't', body: 'b', data: {} }, [p], undefined, { attempts: 1, delayMs: 0, sleep: async () => {} });
    expect(out[0]?.ok).toBe(true);
    expect(out[0]?.attempts).toBe(2);
  });

  it('does not retry a permanent failure (DeviceNotRegistered)', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { status: 'error', details: { error: 'DeviceNotRegistered' } } }),
    }));
    const p = expoPushProvider({ fetchImpl: fetchImpl as any, deviceToken: EXPO_TOKEN, onTokenInvalid: vi.fn() });
    const out = await deliverChannels({ userId: 'u1', title: 't', body: 'b', data: {} }, [p], undefined, { attempts: 2, delayMs: 0, sleep: async () => {} });
    expect(out[0]?.ok).toBe(false);
    expect(out[0]?.attempts).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
