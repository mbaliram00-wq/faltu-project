import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@faltu/db', () => {
    const user = { findUnique: vi.fn() };
    const order = { findMany: vi.fn() };
    const fraudScore = { create: vi.fn() };
    return { prisma: { user, order, fraudScore } };
});
import { prisma } from '@faltu/db';
import { LLM_TRIGGER_SCORE, buildTier3Prompt, cardVelocityScore, deviceVelocityScore, ensembleFraudScore, evaluateOrderFraud, fraudDecision, parseLlmAdvisory, recordVelocity, scoreOrderFraud, } from './order-fraud.js';
const BASE = {
    totalPaisa: 50_000,
    accountAgeDays: 30,
    hour: 14,
    recentTotalsPaisa: [],
};
describe('fraudDecision bands (doc escalation table)', () => {
    it('ALLOW < 0.4, REVIEW 0.4–0.7, BLOCK ≥ 0.7', () => {
        expect(fraudDecision(0.39)).toBe('ALLOW');
        expect(fraudDecision(0.4)).toBe('REVIEW');
        expect(fraudDecision(0.69)).toBe('REVIEW');
        expect(fraudDecision(0.7)).toBe('BLOCK');
    });
});
describe('scoreOrderFraud', () => {
    it('clean daytime order from an old account → ALLOW', () => {
        const v = scoreOrderFraud(BASE);
        expect(v.score).toBe(0);
        expect(v.decision).toBe('ALLOW');
        expect(v.triggeredRules).toEqual([]);
    });
    it('temporal anomaly: 3AM order from an account < 24h old → REVIEW', () => {
        const v = scoreOrderFraud({ ...BASE, accountAgeDays: 0, hour: 3 });
        expect(v.score).toBe(0.5);
        expect(v.decision).toBe('REVIEW');
        expect(v.triggeredRules).toEqual(['temporal-anomaly']);
    });
    it('no temporal anomaly for the same account in daylight', () => {
        expect(scoreOrderFraud({ ...BASE, accountAgeDays: 0, hour: 12 }).score).toBe(0);
    });
    it('no temporal anomaly for an old account at 3AM', () => {
        expect(scoreOrderFraud({ ...BASE, accountAgeDays: 5, hour: 3 }).score).toBe(0);
    });
    it('amount spike: >3σ from 7-day average → REVIEW', () => {
        const v = scoreOrderFraud({
            ...BASE,
            totalPaisa: 500_000,
            recentTotalsPaisa: [1_000, 1_100, 900, 1_050, 950],
        });
        expect(v.score).toBe(0.5);
        expect(v.triggeredRules).toEqual(['amount-spike']);
    });
    it('normal amount within history → no spike', () => {
        const v = scoreOrderFraud({
            ...BASE,
            totalPaisa: 1_100,
            recentTotalsPaisa: [1_000, 1_100, 900, 1_050, 950],
        });
        expect(v.score).toBe(0);
    });
    it('skips spike check with too little history (average would be noise)', () => {
        const v = scoreOrderFraud({
            ...BASE,
            totalPaisa: 999_999_999,
            recentTotalsPaisa: [1_000, 1_000],
        });
        expect(v.score).toBe(0);
    });
    it('address velocity: >2 distinct buyers on one address in 1h → REVIEW', () => {
        const v = scoreOrderFraud({ ...BASE, addressDistinctBuyers: 3 });
        expect(v.score).toBe(0.5);
        expect(v.triggeredRules).toEqual(['address-batch']);
        expect(scoreOrderFraud({ ...BASE, addressDistinctBuyers: 2 }).score).toBe(0);
    });
    it('device velocity: >5 distinct buyers on one device in 24h → BLOCK', () => {
        const v = scoreOrderFraud({ ...BASE, deviceDistinctBuyers: 6 });
        expect(v.score).toBe(0.8);
        expect(v.decision).toBe('BLOCK');
        expect(v.triggeredRules).toEqual(['device-velocity']);
        expect(scoreOrderFraud({ ...BASE, deviceDistinctBuyers: 5 }).score).toBe(0);
    });
});
describe('recordVelocity', () => {
    let kv;
    const store = new Map();
    beforeEach(() => store.clear());
    kv = {
        get: (k) => Promise.resolve(store.get(k) ?? null),
        set: async (k, v, _ttl) => {
            store.set(k, v);
        },
    };
    it('counts distinct buyers per address window and dedupes repeats', async () => {
        await recordVelocity(kv, { buyerId: 'b1', deliveryAddress: 'Flat 4, MG Road' });
        await recordVelocity(kv, { buyerId: 'b1', deliveryAddress: 'Flat 4, MG Road' });
        const out = await recordVelocity(kv, { buyerId: 'b2', deliveryAddress: 'Flat 4, MG Road' });
        expect(out).toEqual({ addressDistinctBuyers: 2, deviceDistinctBuyers: undefined });
    });
    it('separate keys for device and address windows', async () => {
        await recordVelocity(kv, { buyerId: 'b1', deviceId: 'dev-1' });
        const out = await recordVelocity(kv, { buyerId: 'b2', deviceId: 'dev-1' });
        expect(out.deviceDistinctBuyers).toBe(2);
        expect(store.has('fraud:addr:Flat 4, MG Road')).toBe(false);
    });
    it('no fingerprints → nothing recorded', async () => {
        const out = await recordVelocity(kv, { buyerId: 'b1' });
        expect(out).toEqual({});
        expect(store.size).toBe(0);
    });
});
describe('evaluateOrderFraud', () => {
    beforeEach(() => vi.clearAllMocks());
    it('scores from durable data and persists an append-only FraudScore', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 0 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([
            { totalPaisa: 1_000 },
            { totalPaisa: 1_100 },
            { totalPaisa: 900 },
            { totalPaisa: 1_050 },
            { totalPaisa: 950 },
        ]);
        const v = await evaluateOrderFraud({
            orderId: 'o1',
            buyerId: 'b1',
            totalPaisa: 500_000,
            now: new Date('2026-08-03T15:00:00'),
        });
        expect(v.decision).toBe('REVIEW');
        expect(v.triggeredRules).toEqual(['amount-spike']);
        expect(prisma.fraudScore.create).toHaveBeenCalledWith({
            data: {
                orderId: 'o1',
                buyerId: 'b1',
                rulesScore: 0.5,
                finalScore: 0.5,
                decision: 'REVIEW',
                triggeredRules: ['amount-spike'],
            },
        });
        // history query excludes the order being scored and windows to 7 days
        expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ buyerId: 'b1', id: { not: 'o1' } }),
        }));
    });
    it('no velocityKv → velocity rules skipped (graceful seam)', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 30 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const v = await evaluateOrderFraud({
            orderId: 'o2',
            buyerId: 'b2',
            totalPaisa: 1_000,
            deviceId: 'dev-1',
            deliveryAddress: 'Flat 4, MG Road',
            now: new Date('2026-08-03T15:00:00'),
        });
        expect(v.triggeredRules).toEqual([]);
    });
    it('velocityKv wired → velocity counts feed the score', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 30 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const store = new Map();
        const kv = {
            get: (k) => Promise.resolve(store.get(k) ?? null),
            set: async (k, v, _ttl) => {
                store.set(k, v);
            },
        };
        await recordVelocity(kv, { buyerId: 'b3', deliveryAddress: 'Addr X' });
        await recordVelocity(kv, { buyerId: 'b4', deliveryAddress: 'Addr X' });
        const v = await evaluateOrderFraud({
            orderId: 'o3',
            buyerId: 'b5',
            totalPaisa: 1_000,
            deliveryAddress: 'Addr X',
            velocityKv: kv,
            now: new Date('2026-08-03T15:00:00'),
        });
        expect(v.triggeredRules).toContain('address-batch');
    });
});
describe('deviceVelocityScore / ensembleFraudScore (Tier 2)', () => {
    const ev = (deviceId, address) => ({ deviceId, address, at: '2026-08-11T09:00:00Z' });
    it('no events → 0', () => {
        expect(deviceVelocityScore([])).toBe(0);
    });
    it('5 accounts + 5 addresses → 1 (both sides at max)', () => {
        const events = ['d1', 'd2', 'd3', 'd4', 'd5'].map((d, i) => ev(d, `Addr ${i}`));
        expect(deviceVelocityScore(events)).toBe(1);
    });
    it('blends 50/50: 5 accounts on one address → 0.5', () => {
        const events = ['d1', 'd2', 'd3', 'd4', 'd5'].map((d) => ev(d, 'Addr X'));
        expect(deviceVelocityScore(events)).toBe(0.5);
    });
    it('3–4 side counts → 0.5 band; 2 → 0', () => {
        expect(deviceVelocityScore(['d1', 'd2', 'd3'].map((d) => ev(d, 'Addr X')))).toBe(0.25);
        expect(deviceVelocityScore(['d1', 'd2'].map((d) => ev(d)))).toBe(0);
    });
    it('respects custom maxes and clamps at 1', () => {
        const oneAccount = [ev('d1', 'Addr X')];
        expect(deviceVelocityScore(oneAccount, { maxAccountsPerDevice: 1 })).toBe(0);
        expect(deviceVelocityScore(oneAccount, { maxAccountsPerDevice: 999 })).toBe(0);
        // custom max only tightens the 1.0 threshold: 2 accounts > max 1 → velocity
        expect(deviceVelocityScore(['d1', 'd2'].map((d) => ev(d, 'Addr X')), { maxAccountsPerDevice: 1 })).toBe(0.5);
        expect(deviceVelocityScore(Array.from({ length: 10 }, (_, i) => ev(`d${i}`, `Addr ${i}`)))).toBe(1);
    });
    it('ensemble math: 0.7*0.8 + 0.3*0.4 = 0.68', () => {
        expect(ensembleFraudScore(0.8, 0.4)).toBeCloseTo(0.68, 12);
        expect(ensembleFraudScore(0.5, 0.5, { rule: 0.9, velocity: 0.1 })).toBe(0.5);
        expect(ensembleFraudScore(2, 2)).toBe(1);
        expect(ensembleFraudScore(-1, -1)).toBe(0);
    });
    it('evaluateOrderFraud without deviceEvents → tier2 undefined (back-compat)', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 30 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const v = await evaluateOrderFraud({
            orderId: 'o-t2-1',
            buyerId: 'b-t2-1',
            totalPaisa: 1_000,
            now: new Date('2026-08-11T15:00:00'),
        });
        expect(v.tier2).toBeUndefined();
        expect(v.score).toBe(0);
    });
    it('empty deviceEvents → tier2 still computed (velocity 0)', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 30 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const v = await evaluateOrderFraud({
            orderId: 'o-t2-2',
            buyerId: 'b-t2-2',
            totalPaisa: 1_000,
            deviceEvents: [],
            now: new Date('2026-08-11T15:00:00'),
        });
        expect(v.tier2).toEqual({ velocityScore: 0, score: 0 });
    });
    it('high device velocity lifts tier2.score above the plain rules score', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 30 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const v = await evaluateOrderFraud({
            orderId: 'o-t2-3',
            buyerId: 'b-t2-3',
            totalPaisa: 1_000,
            deviceEvents: ['d1', 'd2', 'd3', 'd4', 'd5'].map((d, i) => ev(d, `Addr ${i}`)),
            now: new Date('2026-08-11T15:00:00'),
        });
        expect(v.score).toBe(0);
        expect(v.tier2?.velocityScore).toBe(1);
        expect(v.tier2?.score).toBe(0.3);
        expect(v.tier2.score).toBeGreaterThan(v.score);
    });
});
describe('buildTier3Prompt / parseLlmAdvisory (Tier 3)', () => {
    beforeEach(() => vi.clearAllMocks());
    const ctx = {
        orderId: 'o9',
        totalPaisa: 500_000,
        historySummary: { orderCount: 12, avgTotalPaisa: 1_050 },
        triggeredRules: ['amount-spike'],
    };
    it('prompt carries order context and demands structured output', () => {
        const [sys, user] = buildTier3Prompt(ctx);
        expect(sys?.role).toBe('system');
        expect(user?.content).toContain('order_id: o9');
        expect(user?.content).toContain('12 orders');
        expect(user?.content).toContain('amount-spike');
    });
    it('parses the structured reply', () => {
        const out = parseLlmAdvisory('confidence: 0.82\nreasoning: amount 476x above average\nsuggestion: require OTP');
        expect(out).toEqual({
            confidence: 0.82,
            reasoning: 'amount 476x above average',
            suggestion: 'require OTP',
        });
    });
    it('returns null on unparseable output (advisory is best-effort)', () => {
        expect(parseLlmAdvisory('this is not the format')).toBeNull();
    });
    it('llmReasoner runs only above LLM_TRIGGER_SCORE and never changes the decision', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 0 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const llmReasoner = vi.fn(async () => ({
            confidence: 0.1, // LLM says low risk — must NOT downgrade the BLOCK
            reasoning: 'looks fine',
        }));
        const v = await evaluateOrderFraud({
            orderId: 'o10',
            buyerId: 'b10',
            totalPaisa: 1_000,
            deviceId: 'dev-x',
            velocityKv: {
                get: async () => JSON.stringify(['u1', 'u2', 'u3', 'u4', 'u5']), // 5 prior buyers
                set: async () => { },
            },
            llmReasoner,
            now: new Date('2026-08-04T03:00:00'), // 3AM + new account + 6th device buyer
        });
        expect(v.decision).toBe('BLOCK');
        expect(llmReasoner).toHaveBeenCalledTimes(1);
        expect(prisma.fraudScore.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                llmScore: 0.1,
                llmReasoning: 'looks fine',
                decision: 'BLOCK',
            }),
        });
    });
    it('llmReasoner not called at or below the trigger score', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 30 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const llmReasoner = vi.fn();
        await evaluateOrderFraud({
            orderId: 'o11',
            buyerId: 'b11',
            totalPaisa: 1_000,
            llmReasoner: llmReasoner,
            now: new Date('2026-08-04T15:00:00'),
        });
        expect(LLM_TRIGGER_SCORE).toBe(0.6);
        expect(llmReasoner).not.toHaveBeenCalled();
    });
    it('llmReasoner throwing is swallowed (advisory never breaks creation)', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 0 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const v = await evaluateOrderFraud({
            orderId: 'o12',
            buyerId: 'b12',
            totalPaisa: 1_000,
            deviceId: 'dev-y',
            velocityKv: {
                get: async () => JSON.stringify(['a', 'b', 'c', 'd', 'e']),
                set: async () => { },
            },
            llmReasoner: async () => {
                throw new Error('ollama down');
            },
            now: new Date('2026-08-04T03:00:00'),
        });
        expect(v.decision).toBe('BLOCK');
        expect(prisma.fraudScore.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ llmScore: undefined, llmReasoning: undefined }),
        });
    });
    it('emits fraud.verdict to the bus after scoring (Redpanda integration)', async () => {
        const emit = vi.fn().mockResolvedValue(undefined);
        const busEvents = { emit };
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ accountAgeDays: 1 });
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        vi.mocked(prisma.fraudScore.create).mockResolvedValue({});
        const verdict = await evaluateOrderFraud({
            ...BASE,
            buyerId: 'b1',
            orderId: 'o1',
            busEvents,
        });
        expect(emit).toHaveBeenCalledTimes(1);
        const [event, data] = emit.mock.calls[0];
        expect(event).toBe('fraud.verdict');
        expect(data.orderId).toBe('o1');
        expect(data.score).toBe(verdict.score);
        expect(data.decision).toBe(verdict.decision);
        expect(Array.isArray(data.triggeredRules)).toBe(true);
    });
});
describe('cardVelocityScore (FRAUD_DETECTION.md: same card >3 orders/10min → review)', () => {
    const t = (min) => new Date(Date.parse('2026-08-22T12:10:00Z') - min * 60_000).toISOString();
    const now = '2026-08-22T12:10:00Z';
    it('is 0 at or under the doc threshold', () => {
        expect(cardVelocityScore([], { now })).toBe(0);
        expect(cardVelocityScore([{ at: t(1) }, { at: t(2) }, { at: t(3) }], { now })).toBe(0);
    });
    it('is 1 when the card exceeds 3 orders inside the 10-minute window', () => {
        const uses = [{ at: t(1) }, { at: t(2) }, { at: t(3) }, { at: t(11) }, { at: t(0.5) }];
        expect(cardVelocityScore(uses, { now })).toBe(1);
    });
    it('ignores uses outside the trailing window', () => {
        // t(11) is outside a 10-min window; only 3 remain → no breach
        const uses = [{ at: t(1) }, { at: t(2) }, { at: t(3) }, { at: t(11) }];
        expect(cardVelocityScore(uses, { now })).toBe(0);
    });
    it('honors a custom window and threshold', () => {
        const uses = [{ at: t(1) }, { at: t(2) }];
        expect(cardVelocityScore(uses, { now, windowMin: 5, maxOrders: 1 })).toBe(1);
    });
});
//# sourceMappingURL=order-fraud.test.js.map