import { describe, it, expect } from 'vitest';
import { authorizeWebhook, hmacSha256Hex, verifyHmacSignature } from './webhook-auth.js';

describe('webhook-auth', () => {
  const secret = 'dev-webhook-secret-change-me';
  const body = '{"paymentId":"p","gatewayTxId":"g"}';

  it('accepts shared secret', () => {
    expect(authorizeWebhook(secret, { sharedSecret: secret })).toBe(true);
    expect(authorizeWebhook(secret, { sharedSecret: 'nope' })).toBe(false);
  });

  it('accepts valid HMAC signature with dedicated secret', () => {
    const razorpaySecret = 'razorpay-dedicated-secret';
    const sig = hmacSha256Hex(body, razorpaySecret);
    expect(verifyHmacSignature(body, sig, razorpaySecret)).toBe(true);
    expect(authorizeWebhook(secret, { razorpaySignature: sig, rawBody: body }, razorpaySecret)).toBe(true);
  });

  it('rejects HMAC signed with the shared secret (no fallback)', () => {
    const sig = hmacSha256Hex(body, secret);
    expect(authorizeWebhook(secret, { razorpaySignature: sig, rawBody: body })).toBe(false);
  });

  it('rejects bad HMAC', () => {
    expect(authorizeWebhook(secret, { razorpaySignature: 'deadbeef', rawBody: body }, secret)).toBe(false);
  });

  it('rejects missing secret config', () => {
    expect(authorizeWebhook(undefined, { sharedSecret: 'x' })).toBe(false);
  });

  it('skips re-verification when preVerified by the route (dedicated razorpay secret)', () => {
    expect(authorizeWebhook(undefined, { preVerified: true })).toBe(true);
    expect(authorizeWebhook(secret, { sharedSecret: 'nope', preVerified: true })).toBe(true);
  });
});
