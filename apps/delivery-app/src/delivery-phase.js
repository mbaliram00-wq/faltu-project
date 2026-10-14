const TERMINAL = new Set(['DELIVERED', 'RETURNED', 'CANCELLED', 'REFUNDED', 'SETTLED']);
const EXCEPTION = new Set(['FAILED_DELIVERY']);
const ACTIVE = new Set(['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'RE_ATTEMPT']);
export function isTerminalStatus(status) {
    return TERMINAL.has(status);
}
export function isActiveDelivery(status) {
    return ACTIVE.has(status);
}
export function deliveryPhase(p) {
    const { status } = p;
    if (TERMINAL.has(status))
        return 'COMPLETE';
    if (EXCEPTION.has(status))
        return 'EXCEPTION';
    if (status === 'ASSIGNED')
        return p.atPickup ? 'AT_PICKUP' : 'TO_PICKUP';
    if (status === 'PICKED_UP')
        return 'TO_CUSTOMER';
    if (status === 'IN_TRANSIT' || status === 'RE_ATTEMPT') {
        return p.atCustomer ? 'AT_DELIVERY' : 'TO_CUSTOMER';
    }
    return 'ASSIGNMENT';
}
export function nextAction(p) {
    const { status } = p;
    if (status === 'ASSIGNED') {
        return p.atPickup
            ? { id: 'CONFIRM_PICKUP', label: 'Confirm pickup', to: 'PICKED_UP' }
            : { id: 'NAVIGATE_TO_PICKUP', label: 'Navigate to pickup' };
    }
    if (status === 'PICKED_UP') {
        return { id: 'START_DELIVERY', label: 'Start delivery', to: 'IN_TRANSIT' };
    }
    if (status === 'IN_TRANSIT' || status === 'RE_ATTEMPT') {
        return p.atCustomer
            ? { id: 'COMPLETE_DELIVERY', label: 'Complete delivery', to: 'DELIVERED' }
            : { id: 'ARRIVED_AT_CUSTOMER', label: "I'm here" };
    }
    if (status === 'FAILED_DELIVERY') {
        return { id: 'RE_ATTEMPT', label: 'Re-attempt delivery', to: 'RE_ATTEMPT' };
    }
    return { id: 'NONE', label: 'No action' };
}
export function secondaryActions(p) {
    const out = [];
    if (p.status === 'ASSIGNED' && !p.atPickup) {
        out.push({ id: 'ARRIVED_AT_PICKUP', label: "I'm here" });
    }
    if ((p.status === 'IN_TRANSIT' || p.status === 'RE_ATTEMPT') && !p.atCustomer) {
        out.push({ id: 'ARRIVED_AT_CUSTOMER', label: "I'm here" });
    }
    if (p.status === 'FAILED_DELIVERY') {
        out.push({ id: 'RETURN_TO_STORE', label: 'Return to store', to: 'RETURNED' });
    }
    return out;
}
export function canReportIssue(status) {
    return ACTIVE.has(status);
}
//# sourceMappingURL=delivery-phase.js.map