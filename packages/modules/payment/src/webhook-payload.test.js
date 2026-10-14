import { describe, it, expect } from 'vitest';
import { normalizeWebhookBody } from './webhook-payload.js';
const paymentId = '11111111-1111-4111-8111-111111111111';
describe('normalizeWebhookBody', () => {
    it('accepts Stage 1 flat body', () => {
        expect(normalizeWebhookBody({ paymentId, gatewayTxId: 'pay_abc' })).toEqual({ paymentId, gatewayTxId: 'pay_abc' });
    });
    it('accepts Razorpay-like envelope with notes.paymentId', () => {
        expect(normalizeWebhookBody({
            event: 'payment.captured',
            payload: {
                payment: {
                    entity: {
                        id: 'pay_Rzp123',
                        notes: { paymentId },
                    },
                },
            },
        })).toEqual({ paymentId, gatewayTxId: 'pay_Rzp123', event: 'payment.captured' });
    });
    it('rejects garbage', () => {
        expect(normalizeWebhookBody({})).toBeNull();
        expect(normalizeWebhookBody({ paymentId: 'nope', gatewayTxId: 'x' })).toBeNull();
    });
});
//# sourceMappingURL=webhook-payload.test.js.map