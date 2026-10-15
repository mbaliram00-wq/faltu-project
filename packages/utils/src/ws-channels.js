/**
 * Shared WS channel/event contract between the monolith producer (`bcast`)
 * and the ws-gateway consumer/policy — one source for channel names and the
 * fleet-ops bridge set so both sides of the process split never drift.
 */
export const WS_BROADCAST_CHANNEL = 'ws:broadcast';
export const OPS_ORDERS_CHANNEL = 'ops:orders';
export const OPS_FLEET_CHANNEL = 'ops:fleet';
export const userChannel = (id) => `user:${id}`;
/** Location-stream events mirrored onto OPS_FLEET_CHANNEL by the gateway bridge. */
export const FLEET_OPS_EVENTS = new Set(['location.ping', 'location.matched']);
//# sourceMappingURL=ws-channels.js.map