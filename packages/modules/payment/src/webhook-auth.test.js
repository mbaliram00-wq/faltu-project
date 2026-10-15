import { describe, it, expect } from 'vitest';
import { authorizeWebhook, hmacSha256Hex, verifyHmacSignature } from './webhook-auth.js';
describe('webhook-auth', () => {
    const secret = 'dev-webhook-secret-change-me';
    const body = '{"paymentId":"p","gatewayTxId":"g"}';
    it('accepts shared secret', () => {
        expect(authorizeWebhook(secret, { sharedSecret: secret })).toBe(true);
        expect(authorizeWebhook(secret, { sharedSecret: 'nope' })).toBe(false);
    });
    it('accepts valid HMAC signature', () => {
        const sig = hmacSha256Hex(body, secret);
        expect(verifyHmacSignature(body, sig, secret)).toBe(true);
        expect(authorizeWebhook(secret, { razorpaySignature: sig, rawBody: body })).toBe(true);
    });
    it('rejects bad HMAC', () => {
        expect(authorizeWebhook(secret, { razorpaySignature: 'deadbeef', rawBody: body })).toBe(false);
    });
    it('rejects missing secret config', () => {
        expect(authorizeWebhook(undefined, { sharedSecret: 'x' })).toBe(false);
    });
    it('skips re-verification when preVerified by the route (dedicated razorpay secret)', () => {
        expect(authorizeWebhook(undefined, { preVerified: true })).toBe(true);
        expect(authorizeWebhook(secret, { sharedSecret: 'nope', preVerified: true })).toBe(true);
    });
});
//# sourceMappingURL=webhook-auth.test.js.map