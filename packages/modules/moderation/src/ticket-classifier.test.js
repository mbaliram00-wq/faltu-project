import { describe, it, expect } from 'vitest';
import { classifyTicket, llmClassifyTicket, topTicketIntent } from './ticket-classifier.js';
describe('classifyTicket (deterministic keyword scoring)', () => {
    it('refund request routes to refund', () => {
        const c = classifyTicket('I want a refund for my last order, give me my money back');
        expect(c.refund).toBeGreaterThanOrEqual(0.5);
        expect(topTicketIntent(c)).toBe('refund');
    });
    it('tracking question routes to order_status', () => {
        const c = classifyTicket('Where is my order? Please share tracking update');
        expect(c.order_status).toBeGreaterThanOrEqual(0.5);
        expect(topTicketIntent(c)).toBe('order_status');
    });
    it('delivery complaint routes to delivery', () => {
        const c = classifyTicket('The rider never came to my doorstep, delivery missing');
        expect(c.delivery).toBeGreaterThanOrEqual(0.5);
        expect(topTicketIntent(c)).toBe('delivery');
    });
    it('payment failure routes to payment', () => {
        const c = classifyTicket('My payment failed, money deducted from card twice');
        expect(c.payment).toBeGreaterThanOrEqual(0.5);
        expect(topTicketIntent(c)).toBe('payment');
    });
    it('account issue routes to account', () => {
        const c = classifyTicket('Cannot login, password reset otp not received');
        expect(c.account).toBeGreaterThanOrEqual(0.5);
        expect(topTicketIntent(c)).toBe('account');
    });
    it('damaged item routes to product', () => {
        const c = classifyTicket('Item delivered damaged, product quality is bad');
        expect(c.product).toBeGreaterThanOrEqual(0.5);
        expect(topTicketIntent(c)).toBe('product');
    });
    it('2+ hits in one class saturate at 1.0', () => {
        const c = classifyTicket('refund refunded reimbursement money back');
        expect(c.refund).toBe(1);
    });
    it('multi-word phrases match across separators (money-back)', () => {
        const c = classifyTicket('please give me my money-back');
        expect(c.refund).toBeGreaterThanOrEqual(0.5);
    });
    it('generic text scores 0 on every class and tops as other', () => {
        const c = classifyTicket('Hello, can you help me with something?');
        expect(c).toEqual({ refund: 0, order_status: 0, delivery: 0, payment: 0, account: 0, product: 0 });
        expect(topTicketIntent(c)).toBe('other');
    });
});
describe('llmClassifyTicket (LLM seam)', () => {
    it('surfaces intent/summary from valid JSON (tolerant to prose)', async () => {
        const r = await llmClassifyTicket('my wallet was charged twice', {
            llm: async () => 'Sure! {"intent": "payment", "summary": "double charge"} done',
        });
        expect(r).toEqual({ intent: 'payment', summary: 'double charge' });
    });
    it('garbage from seam falls back to deterministic routing', async () => {
        const r = await llmClassifyTicket('I want a refund please', {
            llm: async () => 'not json at all',
        });
        expect(r.intent).toBe('refund');
    });
    it('invalid intent value falls back too', async () => {
        const r = await llmClassifyTicket('where is my order', {
            llm: async () => '{"intent": "nonsense", "summary": "x"}',
        });
        expect(r.intent).toBe('order_status');
    });
    it('no seam returns deterministic fallback', async () => {
        const r = await llmClassifyTicket('cannot login to my account');
        expect(r.intent).toBe('account');
    });
    it('seam throwing returns deterministic fallback', async () => {
        const r = await llmClassifyTicket('never got my delivery', {
            llm: async () => {
                throw new Error('llm down');
            },
        });
        expect(r.intent).toBe('delivery');
    });
});
//# sourceMappingURL=ticket-classifier.test.js.map