import { describe, it, expect } from 'vitest';
import { hungarian, solveBatchAssignment, MAX_BATCH_RIDERS } from './batch.js';
function r(riderId, score) {
    return {
        riderId,
        score,
        factors: {
            etaToStoreMin: 5,
            etaToBuyerMin: 5,
            surgeMultiplier: 1,
            rating: 4,
            minsSinceLastAssignment: 10,
            storeFamiliarity: 0.5,
            surgeAcceptanceRate: 0.5,
        },
    };
}
/** Brute-force minimum-cost perfect matching (orders × riders permutations). */
function bruteCost(cost) {
    const n = cost.length;
    if (n === 0)
        return 0;
    const perms = [];
    const perm = [];
    const used = new Set();
    function walk() {
        if (perm.length === n) {
            perms.push([...perm]);
            return;
        }
        for (let j = 0; j < n; j++) {
            if (!used.has(j)) {
                used.add(j);
                perm.push(j);
                walk();
                perm.pop();
                used.delete(j);
            }
        }
    }
    walk();
    let best = Infinity;
    for (const p of perms) {
        let sum = 0;
        for (let i = 0; i < n; i++)
            sum += cost[i][p[i]];
        best = Math.min(best, sum);
    }
    return best;
}
describe('hungarian (minimum-weight perfect matching)', () => {
    it('solves the textbook 3×3 case', () => {
        const cost = [
            [4, 1, 3],
            [2, 0, 5],
            [3, 2, 2],
        ];
        const a = hungarian(cost);
        const total = a.reduce((s, col, i) => s + cost[i][col], 0);
        expect(total).toBe(bruteCost(cost));
    });
    it('matches brute force on random 1–6 row matrices', () => {
        for (let trial = 0; trial < 200; trial++) {
            const n = 1 + (trial % 6);
            const cost = Array.from({ length: n }, () => Array.from({ length: n }, () => Math.floor(Math.random() * 20)));
            const a = hungarian(cost);
            const total = a.reduce((s, col, i) => s + cost[i][col], 0);
            expect(total).toBe(bruteCost(cost));
        }
    });
    it('handles zero rows', () => {
        expect(hungarian([])).toEqual([]);
    });
});
describe('solveBatchAssignment', () => {
    it('assigns each order its best rider when pools don’t overlap', () => {
        const out = solveBatchAssignment([
            [r('A', 0.9), r('B', 0.3)],
            [r('C', 0.8), r('D', 0.2)],
        ]);
        expect(out).toEqual([0, 0]);
    });
    it('resolves rider contention globally (not greedily per order)', () => {
        // Order 0 wants A (0.95) or B (0.9); order 1 wants only B (0.99).
        // Greedy: order 0 takes A → order 1 stuck. Optimal: order 0 → B? No —
        // order 0 → A (0.05 cost), order 1 → B (0.01): total 0.06 beats 0.10+INF.
        const out = solveBatchAssignment([
            [r('A', 0.95), r('B', 0.9)],
            [r('B', 0.99)],
        ]);
        expect(out).toEqual([0, 0]);
    });
    it('leaves orders with no available rider unassigned (-1)', () => {
        const out = solveBatchAssignment([
            [r('A', 0.9)],
            [r('B', 0.8)],
            [r('A', 0.95)],
        ]);
        expect(out[0]).toBe(0);
        expect(out[1]).toBe(0);
        expect(out[2]).toBe(-1); // only A and B exist; both taken
    });
    it('falls back to greedy nearest-first beyond MAX_BATCH_RIDERS', () => {
        const riders = Array.from({ length: MAX_BATCH_RIDERS + 1 }, (_, i) => r(`r${i}`, 0.99));
        const orders = [
            [...riders],
            [r('x', 0.5), ...riders.slice(0, 3)],
        ];
        const out = solveBatchAssignment(orders);
        // greedy: order 0 takes its first (r0); order 1 takes its first untaken (x)
        expect(orders[0][out[0]].riderId).toBe('r0');
        expect(orders[1][out[1]].riderId).toBe('x');
    });
    it('empty order list → empty assignment', () => {
        expect(solveBatchAssignment([])).toEqual([]);
    });
});
//# sourceMappingURL=batch.test.js.map