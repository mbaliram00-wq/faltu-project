import { describe, it, expect } from 'vitest';
import { mockPspWebhook, mockGatewayTxId } from './mock-psp.js';
import { authorizeWebhook, verifyHmacSignature } from './webhook-auth.js';
describe('mockPspWebhook', () => {
    const secret = 'dev-webhook-secret-change-me';
    const checkout = {
        paymentId: '11111111-1111-4111-8111-111111111111',
        orderId: '22222222-2222-4222-8222-222222222222',
        amountPaisa: 10000,
        gatewayTxId: mockGatewayTxId('11111111-1111-4111-8111-111111111111'),
    };
    it('shared-secret mode authorizes', () => {
        const w = mockPspWebhook(checkout, secret, 'shared-secret');
        expect(authorizeWebhook(secret, { sharedSecret: w.headers['x-webhook-secret'] })).toBe(true);
        expect(w.body.gatewayTxId.startsWith('mock_tx_')).toBe(true);
    });
    it('hmac mode authorizes', () => {
        const w = mockPspWebhook(checkout, secret, 'hmac');
        expect(authorizeWebhook(secret, {
            razorpaySignature: w.headers['x-razorpay-signature'],
            rawBody: w.rawBody,
        })).toBe(true);
        expect(verifyHmacSignature(w.rawBody, w.headers['x-razorpay-signature'], secret)).toBe(true);
    });
});
//# sourceMappingURL=mock-psp.test.js.map