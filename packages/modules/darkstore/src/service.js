/**
 * Dark Store Location AI (docs/ai-integration-plan.md C.5): demand-heatmap
 * site selection for new dark stores. Deterministic weighted scoring — no ML.
 * Every input is a caller seam (zoneDemand / zones / meta), so the module
 * stays pure; the monolith wires prisma + H3 res-7 buckets. Population
 * density and purchasing power are seams defaulting to neutral 0.5.
 */
/** Weighted factors (C.5): log-scaled demand dominates; competition is a penalty. */
export const DARKSTORE_WEIGHTS = {
    demandOrders: 0.35,
    demandGmv: 0.25,
    purchasingPower: 0.2,
    populationDensity: 0.15,
    supplyCompetition: 0.05,
};
/** Log-scaling reference points: a zone at/above these maxes the factor. */
const ORDERS_REF = 1_000;
const GMV_REF_PAISA = 5_000_000;
function clamp01(v) {
    return Math.min(1, Math.max(0, v));
}
export function scoreCell(input) {
    const spend = clamp01(input.purchasingPower ?? 0.5);
    const pop = clamp01(input.populationDensity ?? 0.5);
    const comp = clamp01(input.supplyCompetition);
    const ordersNorm = Math.min(Math.log1p(Math.max(0, input.demandOrders)) / Math.log1p(ORDERS_REF), 1);
    const gmvNorm = Math.min(Math.log1p(Math.max(0, input.demandGmvPaisa)) / Math.log1p(GMV_REF_PAISA), 1);
    const raw = DARKSTORE_WEIGHTS.demandOrders * ordersNorm +
        DARKSTORE_WEIGHTS.demandGmv * gmvNorm +
        DARKSTORE_WEIGHTS.purchasingPower * spend +
        DARKSTORE_WEIGHTS.populationDensity * pop -
        DARKSTORE_WEIGHTS.supplyCompetition * comp;
    return Math.min(100, Math.max(0, Math.round(raw * 10_000) / 100));
}
export async function recommendDarkStores(deps, opts = {}) {
    const minScore = opts.minScore ?? 50;
    const limit = opts.limit ?? 5;
    let zones = [];
    try {
        zones = await deps.zones();
    }
    catch {
        // best effort — no candidate zones, no recommendations
    }
    const ranked = [...zones].sort((a, b) => b.demand - a.demand).slice(0, deps.topN);
    const out = [];
    for (const z of ranked) {
        let demand = null;
        try {
            demand = await deps.zoneDemand(z.cell);
        }
        catch {
            // seam failure → skip the zone, never crash the recommendation set
        }
        if (!demand)
            continue;
        let meta = {};
        try {
            meta = (await deps.meta(z.cell)) ?? {};
        }
        catch {
            // missing meta → neutral defaults
        }
        const score = scoreCell({
            cell: z.cell,
            demandOrders: demand.orders,
            demandGmvPaisa: demand.gmvPaisa,
            supplyCompetition: meta.supplyCompetition ?? 0,
            populationDensity: meta.populationDensity,
            purchasingPower: meta.purchasingPower,
        });
        if (score < minScore)
            continue;
        out.push({ cell: z.cell, score, gmvPaisa: demand.gmvPaisa, orders: demand.orders });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
//# sourceMappingURL=service.js.map