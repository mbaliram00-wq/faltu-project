/**
 * Fleet map projection (REALTIME_OPS_DASHBOARD.md Fleet map row): live
 * rider fixes → SVG coords inside an anchor-city bounding box. Pure math —
 * no tile server / external map lib.
 */
export interface FleetPoint {
    riderId: string;
    lat: number;
    lng: number;
    speedKmh?: number;
    batteryLevel?: number;
    /** Last frame time (Date.now() ms) — stale riders drop off the panel. */
    updatedAt: number;
}
/** Demo anchor city box (~±6km around Gurgaon Sector 29). */
export declare const FLEET_VIEW: {
    lat: number;
    lng: number;
    spanDeg: number;
};
/** Riders dark for longer than this leave the map until their next ping. */
export declare const STALE_MS = 60000;
/** Percent coords (0–100, y north-up) clamped to the viewport; null on junk input. */
export declare function projectRider(lat: number, lng: number, view?: {
    lat: number;
    lng: number;
    spanDeg: number;
}): {
    x: number;
    y: number;
} | null;
/** Riders dark for >1 minute leave the map until their next ping. */
export declare function pruneStale(points: FleetPoint[], nowMs: number, staleAfterMs?: number): FleetPoint[];
//# sourceMappingURL=fleet-map.d.ts.map