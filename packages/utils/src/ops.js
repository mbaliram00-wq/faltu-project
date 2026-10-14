/**
 * Partner console metrics + status presentation — pure, unit-testable.
 * Money is integer paisa (ADR-005); formatting happens in the view.
 */
/** Semantic tone for an order status badge. */
export function statusTone(status) {
    switch (String(status)) {
        case 'PAYMENT_CONFIRMED':
            return 'warning';
        case 'STORE_ACCEPTED':
        case 'PICKING':
        case 'PACKING':
            return 'info';
        case 'PACKED':
        case 'ASSIGNED':
        case 'PICKED_UP':
        case 'IN_TRANSIT':
        case 'DELIVERED':
        case 'SETTLED':
            return 'success';
        case 'CANCELLED':
        case 'REFUNDED':
        case 'REJECTED':
        case 'FAILED_DELIVERY':
        case 'RETURNED':
            return 'error';
        case 'RETURN_REQUESTED':
            return 'warning';
        default:
            return '';
    }
}
/** Statuses that are still on the store's plate (action or fulfilment open). */
export const OPEN_ORDER_STATUSES = [
    'PAYMENT_CONFIRMED',
    'STORE_ACCEPTED',
    'PICKING',
    'PACKING',
    'PACKED',
    'ASSIGNED',
    'PICKED_UP',
    'IN_TRANSIT',
];
/** Money that counts toward revenue (settled or in flight, never cancelled/refunded). */
export function countsTowardRevenue(status) {
    return !['CANCELLED', 'REFUNDED', 'REJECTED'].includes(String(status));
}
/** KPI rollup for the dashboard. `orders` is the full store list. */
export function summarizeOrders(orders) {
    let open = 0;
    let unaccepted = 0;
    let preparing = 0;
    let readyToDispatch = 0;
    let inDelivery = 0;
    let revenuePaisa = 0;
    let revenueCount = 0;
    for (const o of orders) {
        const st = String(o.status);
        if (OPEN_ORDER_STATUSES.includes(st))
            open++;
        if (st === 'PAYMENT_CONFIRMED')
            unaccepted++;
        if (st === 'STORE_ACCEPTED' || st === 'PICKING' || st === 'PACKING')
            preparing++;
        if (st === 'PACKED')
            readyToDispatch++;
        if (st === 'ASSIGNED' || st === 'PICKED_UP' || st === 'IN_TRANSIT')
            inDelivery++;
        if (countsTowardRevenue(st) && typeof o.totalPaisa === 'number') {
            revenuePaisa += o.totalPaisa;
            revenueCount++;
        }
    }
    return {
        total: orders.length,
        open,
        unaccepted,
        preparing,
        readyToDispatch,
        inDelivery,
        revenuePaisa,
        avgOrderPaisa: revenueCount > 0 ? Math.round(revenuePaisa / revenueCount) : 0,
    };
}
/** Low/out-of-stock rollup across the tracked inventory. */
export function stockAlerts(products, inventory, lowThreshold = 5) {
    const avail = new Map(inventory.map((i) => [String(i.productId), i.available ?? 0]));
    let lowCount = 0;
    let outCount = 0;
    for (const p of products) {
        const a = avail.get(String(p.id)) ?? 0;
        if (a <= 0)
            outCount++;
        else if (a <= lowThreshold)
            lowCount++;
    }
    return { lowCount, outCount };
}
/* ── Presentation helpers ──────────────────────────────────────────────── */
const STATUS_LABELS = {
    CREATED: 'Created',
    PENDING_PAYMENT: 'Pending payment',
    PAYMENT_CONFIRMED: 'Payment confirmed',
    STORE_ACCEPTED: 'Store accepted',
    PICKING: 'Picking',
    PACKING: 'Packing',
    PACKED: 'Packed',
    ASSIGNED: 'Assigned',
    PICKED_UP: 'Picked up',
    IN_TRANSIT: 'In transit',
    DELIVERED: 'Delivered',
    RETURN_REQUESTED: 'Return requested',
    REJECTED: 'Return rejected',
    FAILED_DELIVERY: 'Failed delivery',
    RE_ATTEMPT: 'Re-attempt',
    RETURNED: 'Returned',
    CANCELLED: 'Cancelled',
    REFUNDED: 'Refunded',
    SETTLEMENT_PENDING: 'Settlement pending',
    SETTLED: 'Settled',
};
/** Human label for a status enum; unknown values fall back to spaced snake. */
export function statusLabel(status) {
    return STATUS_LABELS[String(status)] ?? String(status).replaceAll('_', ' ').toLowerCase();
}
const DAY_MIN = 24 * 60;
/**
 * Urgency chip for an unaccepted order. Missing SLA → no chip.
 * Age of a day or more is `Nd late`, never `SLA +14977m`.
 */
export function slaUrgency(ageMin, slaMinutes) {
    if (!(slaMinutes > 0) || ageMin <= 0)
        return { kind: 'none', label: '' };
    const over = ageMin >= slaMinutes;
    const aging = !over && ageMin >= Math.round(slaMinutes / 2);
    if (!over && !aging)
        return { kind: 'none', label: '' };
    if (ageMin >= DAY_MIN) {
        return { kind: 'over', label: `${Math.floor(ageMin / DAY_MIN)}d late` };
    }
    return over
        ? { kind: 'over', label: `SLA +${ageMin - slaMinutes}m` }
        : { kind: 'aging', label: `Aging ${ageMin}m` };
}
const URGENCY_RANK = {
    PAYMENT_CONFIRMED: 0, // needs a human now
    STORE_ACCEPTED: 1,
    PICKING: 1,
    PACKED: 2, // ready to hand off
    ASSIGNED: 3,
    PICKED_UP: 3,
    IN_TRANSIT: 3,
};
/**
 * Operator sort: action-needed statuses first, oldest-first inside each
 * bucket (FIFO is the fairest queue), terminal orders last newest-first.
 * Stable for identical keys.
 */
export function sortOrdersForOps(orders) {
    return orders
        .map((o, i) => ({ o, i }))
        .sort((a, b) => {
        const ra = URGENCY_RANK[String(a.o.status)] ?? 4;
        const rb = URGENCY_RANK[String(b.o.status)] ?? 4;
        if (ra !== rb)
            return ra - rb;
        const ca = String(a.o.createdAt ?? '');
        const cb = String(b.o.createdAt ?? '');
        if (ca !== cb) {
            // Active buckets: oldest first. Terminal bucket: newest first.
            return ra === 4 ? (ca < cb ? 1 : -1) : ca < cb ? -1 : 1;
        }
        return a.i - b.i;
    })
        .map(({ o }) => o);
}
/** What the operator is about to accept. First line, then how many more. */
export function orderGlance(items, nameOf) {
    const list = items ?? [];
    const first = list[0];
    if (!first)
        return '';
    const name = first.name?.trim() || (first.productId && nameOf?.(String(first.productId))) || 'Item';
    const extra = list.length - 1;
    const head = `${first.quantity}× ${name}`;
    return extra > 0 ? `${head} +${extra}` : head;
}
/** 0 = out, 1 = at or under the local low threshold, 2 = ok. Threshold is a client guess. */
export function stockRank(available, lowAt) {
    if (available <= 0)
        return 0;
    if (available <= lowAt)
        return 1;
    return 2;
}
/** Orders waiting on store acceptance. */
export function pendingAcceptance(orders) {
    return orders.filter((o) => String(o.status) === 'PAYMENT_CONFIRMED');
}
/** JWT roles that exist today. Does not invent owner or inventory_manager. */
export function surfaceFor(role) {
    if (role === 'picker')
        return 'floor-pick';
    if (role === 'packer')
        return 'floor-pack';
    return 'ops';
}
export function showsEarnings(surface) {
    return surface === 'ops';
}
/** Accept, decline, dispatch, payout. Floor confirms lines; it does not run the store. */
export function showsOpsMutations(surface) {
    return surface === 'ops';
}
//# sourceMappingURL=ops.js.map