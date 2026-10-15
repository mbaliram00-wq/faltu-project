export const IDLE_SYNC = { state: 'LOCAL' };
export function beginSync() {
    return { state: 'SYNCING' };
}
export function confirmSync() {
    return { state: 'CONFIRMED' };
}
export function failSync(message) {
    return { state: 'FAILED', error: message };
}
export function isPending(s) {
    return s.state === 'SYNCING';
}
export function syncLabel(s) {
    switch (s.state) {
        case 'SYNCING':
            return 'Syncing…';
        case 'CONFIRMED':
            return 'Confirmed';
        case 'FAILED':
            return s.error ?? 'Not saved';
        case 'LOCAL':
        default:
            return 'On this device';
    }
}
/** Flip locally and mark pending; server answer decides confirm/revert. */
export function setAvailability(current, online) {
    return { online, status: beginSync() };
}
export function confirmAvailability(online) {
    return { online, status: confirmSync() };
}
/** Server rejected (or the request failed) — restore the last confirmed value. */
export function rejectAvailability(previous, message) {
    return { online: previous.online, status: failSync(message) };
}
//# sourceMappingURL=sync-state.js.map