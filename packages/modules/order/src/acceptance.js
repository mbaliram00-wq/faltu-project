/**
 * Substitution V2 (Roadmap Phase 5-lite): cohort acceptance learning.
 * Pair stats (from→to) come from a KV (Redis hash in monolith; injected in tests).
 * Ranking blends price proximity with cohort acceptance rate; an optional LLM
 * rerank seam (AI Gateway) is applied last.
 */
/** Deterministic V2 rank: price proximity primary, acceptance rate boost (0..1 blend). */
export function rankCandidates(candidates, origPricePaisa, statsByTo) {
    return candidates
        .map((c) => {
        const s = statsByTo[c.productId];
        const acceptanceRate = s && s.offered > 0 ? s.accepted / s.offered : 0;
        const priceDist = Math.abs(c.pricePaisa - origPricePaisa) / Math.max(origPricePaisa, 1);
        const score = (1 - Math.min(priceDist, 1)) * 0.7 + acceptanceRate * 0.3;
        return { ...c, acceptanceRate, score };
    })
        .sort((a, b) => b.score - a.score);
}
const VEG_KEYWORDS = /\b(veg|paneer|tofu|dal|lentil|soy|vegetable|salad|raita|idli|dosa|aloo|poha|upma)\b/i;
export function vegFit(name) {
    if (!name)
        return 'unknown';
    if (/\b(chicken|mutton|fish|prawn|egg|biryani|kebab|tandoori|sausage|bacon|ham|pork|beef)\b/i.test(name)) {
        return 'nonveg';
    }
    if (VEG_KEYWORDS.test(name))
        return 'veg';
    return 'unknown';
}
export function dietaryRerank(candidates, orig, ctx = {}) {
    const band = ctx.comfortBandPct ?? 0.25;
    const maxPrice = Math.round(orig.pricePaisa * (1 + band));
    const origVeg = vegFit(orig.name);
    return candidates
        .map((c) => {
        let adj = 0;
        if (ctx.vegOnly && vegFit(c.name) === 'nonveg')
            adj -= 0.3;
        if (origVeg === 'veg' && vegFit(c.name) === 'nonveg')
            adj -= 0.15;
        if (c.pricePaisa <= maxPrice)
            adj += 0.05;
        if (c.pricePaisa > orig.pricePaisa * 1.3)
            adj -= 0.1;
        return { ...c, score: Math.max(0, c.score + adj) };
    })
        .sort((a, b) => b.score - a.score);
}
/**
 * Reorder ranked candidates per an LLM response (JSON array of productIds,
 * e.g. `["p1","p3"]` or `[]` for "none fit"). Unknown ids keep deterministic
 * order, appended after the LLM's picks. Empty/parse-failure → original order.
 */
export function llmRankReorder(llmText, ranked) {
    const m = llmText.match(/\[[^\]]*\]/);
    if (!m)
        return ranked;
    try {
        const ids = JSON.parse(m[0]);
        if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string'))
            return ranked;
        const wanted = ids;
        const byId = new Map(ranked.map((c) => [c.productId, c]));
        const picked = wanted.map((id) => byId.get(id)).filter((c) => !!c);
        const rest = ranked.filter((c) => !wanted.includes(c.productId));
        return [...picked, ...rest];
    }
    catch {
        return ranked;
    }
}
/** In-memory pair stats for tests (monolith uses Redis hash). */
export function memPairStatsKv() {
    const stats = new Map();
    return {
        stats,
        async getPairStats(from) {
            return stats.get(from) ?? {};
        },
        async bump(from, to, stat) {
            const map = stats.get(from) ?? {};
            const cur = map[to] ?? { offered: 0, accepted: 0 };
            cur[stat] += 1;
            map[to] = cur;
            stats.set(from, map);
        },
    };
}
//# sourceMappingURL=acceptance.js.map