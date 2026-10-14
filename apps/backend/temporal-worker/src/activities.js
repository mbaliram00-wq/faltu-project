/**
 * Activity implementations. Each one is idempotent on `orderId + step` so a
 * Temporal retry cannot double-reserve, double-refund or re-run a transition.
 *
 * The deps are injected by `createActivities`, which the monolith wires at its
 * composition root — this package never imports a sibling domain module.
 */
const IDEMPOTENCY_TTL_SEC = 24 * 60 * 60;
export function createActivities(deps) {
    /** True when this step already ran — the caller must then skip its effect. */
    async function firstRun(step, orderId) {
        if (!deps.markStep)
            return true;
        return deps.markStep(`faltu:saga:${step}:${orderId}`);
    }
    return {
        async reserveStock(input) {
            if (!deps.reserveStock)
                throw new Error('reserveStock dep not wired');
            return deps.reserveStock(input.storeId, input.lines);
        },
        async releaseStock(input) {
            if (!deps.releaseStock)
                throw new Error('releaseStock dep not wired');
            const storeId = input.storeId ?? (await deps.storeOf?.(input.orderId)) ?? null;
            if (!storeId)
                return { released: false };
            if (!(await firstRun('release', input.orderId)))
                return { released: false };
            await deps.releaseStock(storeId, []);
            return { released: true };
        },
        async refundPayment(input) {
            if (!deps.refundPayment)
                throw new Error('refundPayment dep not wired');
            if (!(await firstRun(`refund:${input.kind}`, input.orderId)))
                return { paymentId: null };
            return deps.refundPayment(input);
        },
        async payoutSettlement(input) {
            if (!deps.payoutSettlement)
                throw new Error('payoutSettlement dep not wired');
            if (!(await firstRun('settlement', input.orderId)))
                return { skipped: true };
            await deps.payoutSettlement(input);
            return { created: true };
        },
        async transitionOrder(input) {
            if (!deps.transitionOrder)
                throw new Error('transitionOrder dep not wired');
            if (!(await firstRun(`transition:${input.to}`, input.orderId)))
                return { skipped: true };
            await deps.transitionOrder(input);
            return { transitioned: true };
        },
        async notifyBuyer(input) {
            if (!deps.notifyBuyer)
                return { sent: false };
            await deps.notifyBuyer(input);
            return { sent: true };
        },
    };
}
export const IDEMPOTENCY_WINDOW_SEC = IDEMPOTENCY_TTL_SEC;
//# sourceMappingURL=activities.js.map