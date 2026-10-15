import { describe, it, expect, vi } from 'vitest';
vi.mock('@faltu/db', () => {
    const order = {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
    };
    const orderEvent = { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() };
    const orderItem = { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() };
    const product = { findFirst: vi.fn(), findMany: vi.fn() };
    return { prisma: { product, order, orderEvent, orderItem, $transaction: vi.fn() } };
});
import { cxIntent, cxReply } from './cx.js';
import { canAccessOrder } from './access.js';
import { RETURN_WINDOW_MS } from './service.js';
const order = {
    id: 'order-1',
    buyerId: 'buyer-1',
    storeId: 'store-1',
    status: 'IN_TRANSIT',
    totalPaisa: 25000,
    deliveryFeePaisa: 4000,
    surgeMultiplier: 1,
    surgeFeePaisa: 0,
    items: [{ id: 'i1', productId: 'p1', quantity: 1, unitPricePaisa: 25000 }],
    createdAt: '2026-08-01T10:00:00.000Z',
    updatedAt: '2026-08-01T10:30:00.000Z',
};
const find = vi.fn(async () => order);
describe('cxIntent', () => {
    it('classifies by keyword table', () => {
        expect(cxIntent('Where is my order?')).toBe('order_status');
        expect(cxIntent('What is the status of my order')).toBe('order_status');
        expect(cxIntent('Is it out for delivery yet?')).toBe('order_status');
        expect(cxIntent('When will it arrive?')).toBe('eta');
        expect(cxIntent('How long will delivery take')).toBe('eta');
        expect(cxIntent('I want a refund')).toBe('refund_policy');
        expect(cxIntent('Can I return it? or cancel')).toBe('refund_policy');
        expect(cxIntent('Hello there')).toBe('unknown');
    });
});
describe('cxReply', () => {
    it('status reply contains order status text and id', async () => {
        const res = await cxReply('order-1', 'What is the status?', { findOrderById: find });
        expect(res.intent).toBe('order_status');
        expect(res.reply).toContain('order-1');
        expect(res.reply).toContain('IN_TRANSIT');
        expect(res.fallback).toBe(false);
    });
    it('eta reply mentions delivery estimate', async () => {
        const res = await cxReply('order-1', 'When will it arrive?', { findOrderById: find });
        expect(res.intent).toBe('eta');
        expect(res.reply).toMatch(/estimated|no live eta/i);
    });
    it('refund policy reply mentions the return window', async () => {
        const res = await cxReply('order-1', 'How do refunds work?', { findOrderById: find });
        expect(res.intent).toBe('refund_policy');
        expect(res.reply).toContain(`${RETURN_WINDOW_MS / 3_600_000} hours`);
    });
    it('unknown intent gets a generic support reply', async () => {
        const res = await cxReply('order-1', 'hello', { findOrderById: find });
        expect(res.intent).toBe('unknown');
        expect(res.reply).toContain('contact support');
    });
    it('llm seam: reply differs and fallback true', async () => {
        const llm = vi.fn(async (_q, context) => `Refined: ${context.slice(0, 40)}`);
        const res = await cxReply('order-1', 'When will it arrive?', { findOrderById: find, llm });
        expect(res.fallback).toBe(true);
        expect(res.reply).toContain('Refined');
        expect(llm).toHaveBeenCalledOnce();
    });
    it('llm throw falls back to rules reply with fallback false', async () => {
        const llm = vi.fn(async () => {
            throw new Error('ollama down');
        });
        const res = await cxReply('order-1', 'When will it arrive?', { findOrderById: find, llm });
        expect(res.fallback).toBe(false);
        expect(res.reply).not.toContain('ollama down');
        expect(res.reply).toMatch(/estimated|no live eta/i);
    });
    it('notFound when order missing', async () => {
        await expect(cxReply('order-9', 'status?', { findOrderById: async () => null })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
});
describe('cx access', () => {
    it('non-owner buyer denied via canAccessOrder', () => {
        expect(canAccessOrder({ sub: 'buyer-2', role: 'buyer' }, order)).toBe(false);
        expect(canAccessOrder({ sub: 'buyer-1', role: 'buyer' }, order)).toBe(true);
        expect(canAccessOrder({ sub: 's1', role: 'support' }, order)).toBe(true);
    });
});
//# sourceMappingURL=cx.test.js.map