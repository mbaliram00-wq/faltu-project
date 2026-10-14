/**
 * Frequently-bought-together picker.
 * The consumer provides (a) the product being viewed, (b) the co-occurrence
 * counts from the order history aggregate, and (c) the current catalog.
 * Returns up to N suggestions with a one-line "why".
 *
 * ponytail: ranking is co-occurrence + price proximity. No ML.
 */
export function frequentlyBoughtTogether(anchorPaisa, candidates, opts = {}) {
    const max = opts.max ?? 3;
    const minCo = opts.minCoOccurrence ?? 2;
    return candidates
        .filter((c) => c.coOccurrence >= minCo)
        .map((c) => {
        const priceRatio = c.unitPaisa / Math.max(anchorPaisa, 1);
        const priceScore = priceRatio >= 0.2 && priceRatio <= 3 ? 1 : 0.5;
        const score = c.coOccurrence * priceScore;
        const reason = c.coOccurrence >= 10 ? `Bought together ${c.coOccurrence}+ times` : `Goes with your order`;
        return { productId: c.productId, name: c.name, unitPaisa: c.unitPaisa, reason, score };
    })
        .sort((a, b) => b.score - a.score)
        .slice(0, max);
}
//# sourceMappingURL=frequently-bought-together.js.map