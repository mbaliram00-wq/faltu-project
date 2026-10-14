/**
 * Batch assignment (DELIVERY_MATCHING.md): minimum-weight bipartite matching
 * of riders ↔ orders via the Hungarian algorithm (Kuhn–Munkres, O(n³)).
 * Cost = 1 − RiderScore (higher score ⇒ cheaper assignment). Riders missing
 * from an order's candidate list get +INF cost — they stay unassigned unless
 * optimality forces it. Greedy (nearest-first) fallback when the candidate
 * pool exceeds MAX_BATCH_RIDERS (doc: 100).
 */
/** Doc: fall back to greedy when candidate pool exceeds 100 riders. */
export const MAX_BATCH_RIDERS = 100;
const INF = Number.MAX_SAFE_INTEGER / 2;
/**
 * Minimal perfect matching on a square cost matrix (Hungarian). Rows = orders,
 * cols = riders. Returns col (rider) index per row; −1 for impossible rows.
 */
export function hungarian(cost) {
    const n = cost.length;
    const u = new Array(n + 1).fill(0);
    const v = new Array(n + 1).fill(0);
    const p = new Array(n + 1).fill(0);
    const way = new Array(n + 1).fill(0);
    for (let i = 1; i <= n; i++) {
        p[0] = i;
        let j0 = 0;
        const minv = new Array(n + 1).fill(INF);
        const used = new Array(n + 1).fill(false);
        do {
            used[j0] = true;
            const i0 = p[j0];
            let delta = INF;
            let j1 = 0;
            for (let j = 1; j <= n; j++) {
                if (!used[j]) {
                    const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
                    if (cur < minv[j]) {
                        minv[j] = cur;
                        way[j] = j0;
                    }
                    if (minv[j] < delta) {
                        delta = minv[j];
                        j1 = j;
                    }
                }
            }
            for (let j = 0; j <= n; j++) {
                if (used[j]) {
                    u[p[j]] += delta;
                    v[j] -= delta;
                }
                else {
                    minv[j] -= delta;
                }
            }
            j0 = j1;
        } while (p[j0] !== 0);
        do {
            const j1 = way[j0];
            p[j0] = p[j1];
            j0 = j1;
        } while (j0 !== 0);
    }
    const assignment = new Array(n).fill(-1);
    for (let j = 1; j <= n; j++) {
        if (p[j] > 0)
            assignment[p[j] - 1] = j - 1;
    }
    return assignment;
}
/**
 * Assign riders to orders to minimize total cost. `candidatesByOrder[i]` is
 * the ranked candidate list for order i (best-first). Riders absent from a
 * list get +INF cost. Fallback: greedy nearest-first when distinct riders
 * across all lists exceed MAX_BATCH_RIDERS.
 */
export function solveBatchAssignment(candidatesByOrder, opts = {}) {
    const maxRiders = opts.maxRiders ?? MAX_BATCH_RIDERS;
    const allRiders = new Set();
    for (const list of candidatesByOrder) {
        for (const r of list)
            allRiders.add(r.riderId);
    }
    if (allRiders.size > maxRiders) {
        // ponytail: greedy nearest-first per doc — no rebalancing across orders
        // (the doc's fallback is deliberately simple).
        return greedyFallback(candidatesByOrder);
    }
    const riderIdx = new Map([...allRiders].map((id, i) => [id, i]));
    const m = candidatesByOrder.length;
    const n = allRiders.size;
    if (m === 0)
        return [];
    const S = Math.max(m, n);
    const INF_ROW = new Array(S).fill(INF);
    const square = candidatesByOrder.map((list) => {
        const row = new Array(S).fill(INF);
        for (const r of list) {
            row[riderIdx.get(r.riderId)] = Math.max(0, 1 - r.score);
        }
        return row;
    });
    // dummy rows (0-cost): riders beyond the order count may stay unmatched
    for (let i = m; i < S; i++)
        square.push(INF_ROW.map(() => 0));
    const assignment = hungarian(square);
    const riders = [...allRiders];
    const out = new Array(m).fill(-1);
    for (let i = 0; i < m; i++) {
        const col = assignment[i];
        if (col < 0 || col >= n || square[i][col] >= INF / 2)
            continue;
        const idx = candidatesByOrder[i].findIndex((r) => r.riderId === riders[col]);
        if (idx >= 0)
            out[i] = idx;
    }
    return out;
}
function greedyFallback(candidatesByOrder) {
    const taken = new Set();
    return candidatesByOrder.map((list) => {
        const pick = list.find((r) => !taken.has(r.riderId));
        if (!pick)
            return -1;
        taken.add(pick.riderId);
        return list.indexOf(pick);
    });
}
//# sourceMappingURL=batch.js.map