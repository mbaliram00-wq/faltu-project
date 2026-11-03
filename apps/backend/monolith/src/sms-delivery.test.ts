import { describe, expect, it, vi } from 'vitest';
import { assertOtpSmsAvailable, sendOtpSmsWebhook } from './sms-delivery.js';

function captureError(fn: () => void): unknown {
  try {
    fn();
    return undefined;
  } catch (error) {
    return error;
  }
}

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}

describe('assertOtpSmsAvailable', () => {
  it('allows the console fallback only in development and test', () => {
    expect(() => assertOtpSmsAvailable('development', undefined)).not.toThrow();
    expect(() => assertOtpSmsAvailable('test', undefined)).not.toThrow();
  });

  it('fails closed when a non-local environment has no provider', () => {
    expect(captureError(() => assertOtpSmsAvailable('production', undefined))).toMatchObject({
      statusCode: 503,
      code: 'SMS_UNAVAILABLE',
    });
    expect(captureError(() => assertOtpSmsAvailable('staging', undefined))).toMatchObject({
      statusCode: 503,
      code: 'SMS_UNAVAILABLE',
    });
  });

  it('allows configured providers in production', () => {
    expect(() => assertOtpSmsAvailable('production', 'https://sms.example.test/webhook')).not.toThrow();
  });
});

describe('sendOtpSmsWebhook', () => {
  it('sends the canonical phone and OTP, and accepts a 2xx provider response', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 202 } as Response);
    await expect(sendOtpSmsWebhook(
      'https://sms.example.test/webhook',
      '+919876543210',
      '123456',
      fetchImpl as unknown as typeof fetch,
    )).resolves.toBeUndefined();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://sms.example.test/webhook');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(init.body))).toEqual({
      to: '+919876543210',
      body: 'Your Faltu OTP is 123456',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('rejects non-2xx provider responses without exposing the provider body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      text: async () => 'private provider details',
    } as unknown as Response);
    const error = await captureRejection(sendOtpSmsWebhook(
      'https://sms.example.test/webhook',
      '+919876543210',
      '123456',
      fetchImpl as unknown as typeof fetch,
    ));
    expect(error).toMatchObject({ statusCode: 502, code: 'SMS_PROVIDER_REJECTED' });
    expect((error as Error).message).not.toContain('private provider details');
  });

  it('maps timeout/network failures to a safe 502 error', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('private network detail'));
    const error = await captureRejection(sendOtpSmsWebhook(
      'https://sms.example.test/webhook',
      '+919876543210',
      '123456',
      fetchImpl as unknown as typeof fetch,
    ));
    expect(error).toMatchObject({ statusCode: 502, code: 'SMS_DELIVERY_FAILED' });
    expect((error as Error).message).not.toContain('private network detail');
  });
});
