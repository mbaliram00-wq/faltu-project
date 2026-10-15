import { describe, expect, it } from 'vitest';
import { scoreCell, recommendDarkStores } from './service.js';
function deps(zones, demandByCell = {}, metaByCell = {}) {
    return {
        zones: async () => zones,
        zoneDemand: async (cell) => demandByCell[cell] ?? null,
        meta: async (cell) => metaByCell[cell] ?? {},
    };
}
describe('scoreCell', () => {
    const base = {
        cell: '8928308280fffff',
        demandOrders: 100,
        demandGmvPaisa: 500_000,
        supplyCompetition: 0.1,
    };
    it('high demand out-scores low demand', () => {
        const high = scoreCell({ ...base, demandOrders: 900, demandGmvPaisa: 4_500_000 });
        const low = scoreCell({ ...base, demandOrders: 5, demandGmvPaisa: 25_000 });
        expect(high).toBeGreaterThan(low);
    });
    it('purchasing power and population density raise the score', () => {
        const rich = scoreCell({ ...base, purchasingPower: 1, populationDensity: 1 });
        const poor = scoreCell({ ...base, purchasingPower: 0, populationDensity: 0 });
        expect(rich).toBeGreaterThan(poor);
    });
    it('supply competition is a penalty, capped at zero', () => {
        const saturated = scoreCell({ ...base, demandOrders: 0, demandGmvPaisa: 0, supplyCompetition: 1 });
        const empty = scoreCell({ ...base, demandOrders: 0, demandGmvPaisa: 0, supplyCompetition: 0 });
        expect(saturated).toBeLessThan(empty);
    });
    it('output stays within 0..100', () => {
        const max = scoreCell({ ...base, demandOrders: 1e9, demandGmvPaisa: 1e15, purchasingPower: 1, populationDensity: 1, supplyCompetition: 0 });
        const min = scoreCell({ ...base, demandOrders: 0, demandGmvPaisa: 0, purchasingPower: 0, populationDensity: 0, supplyCompetition: 1 });
        expect(max).toBeLessThanOrEqual(100);
        expect(min).toBeGreaterThanOrEqual(0);
    });
});
describe('recommendDarkStores', () => {
    const zones = [
        { cell: 'a', demand: 800 },
        { cell: 'b', demand: 400 },
        { cell: 'c', demand: 100 },
    ];
    const demandByCell = {
        a: { orders: 800, gmvPaisa: 4_000_000 },
        b: { orders: 400, gmvPaisa: 2_000_000 },
        c: { orders: 100, gmvPaisa: 500_000 },
    };
    it('sorts results by score descending', async () => {
        const out = await recommendDarkStores(deps(zones, demandByCell));
        expect(out.map((r) => r.cell)).toEqual(['a', 'b', 'c']);
        expect(out[0]).toEqual({ cell: 'a', score: expect.any(Number), gmvPaisa: 4_000_000, orders: 800 });
    });
    it('applies minScore filter (default 50)', async () => {
        const out = await recommendDarkStores(deps(zones, demandByCell), { minScore: 65 });
        expect(out.map((r) => r.cell)).toEqual(['a', 'b']); // c scores 62.2 < 65
        expect(out.every((r) => r.score >= 65)).toBe(true);
    });
    it('applies limit', async () => {
        const out = await recommendDarkStores(deps(zones, demandByCell), { limit: 2 });
        expect(out).toHaveLength(2);
        expect(out[0].cell).toBe('a');
    });
    it('skips zones when zoneDemand throws or returns null', async () => {
        const throwing = {
            ...deps(zones, demandByCell),
            zoneDemand: async (cell) => {
                if (cell === 'a')
                    throw new Error('db down');
                return demandByCell['b'] ?? null;
            },
        };
        const out = await recommendDarkStores(throwing, { limit: 10 });
        expect(out.some((r) => r.cell === 'a')).toBe(false);
        expect(out.length).toBeGreaterThan(0);
    });
    it('zones() throwing returns empty recommendations, not a crash', async () => {
        const broken = {
            ...deps(zones, demandByCell),
            zones: async () => {
                throw new Error('boom');
            },
        };
        expect(await recommendDarkStores(broken)).toEqual([]);
    });
    it('meta() throwing falls back to defaults', async () => {
        const brokenMeta = {
            ...deps(zones, demandByCell),
            meta: async () => {
                throw new Error('boom');
            },
        };
        const out = await recommendDarkStores(brokenMeta, { limit: 10 });
        expect(out).toHaveLength(3);
    });
    it('topN scores only the highest-demand zones', async () => {
        const topTwo = { ...deps(zones, demandByCell), topN: 2 };
        const out = await recommendDarkStores(topTwo, { limit: 10 });
        expect(out).toHaveLength(2);
        expect(out[0].cell).toBe('a');
        expect(out[1].cell).toBe('b');
    });
});
//# sourceMappingURL=darkstore.test.js.map