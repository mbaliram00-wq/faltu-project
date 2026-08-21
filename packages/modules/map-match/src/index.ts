/**
 * Map-match daemon (DELIVERY_MATCHING.md, roadmap 126): rider GPS tracks
 * matched to the road network via Valhalla /trace_route. Consumes
 * location.ping fixes, accumulates per-rider windows, snaps duplicates,
 * matches when ready, stores + emits location.matched. Fail-open without
 * VALHALLA_URL (straight-line reality, no road network).
 */

export interface MapPoint {
  lat: number;
  lng: number;
  /** epoch seconds (Valhalla shape time). */
  time?: number;
  /** GPS accuracy radius, meters. */
  accuracy?: number;
  updatedAt?: string;
}

export interface MapMatchInput {
  riderId: string;
  /** fixes from the location window or an admin replay. */
  points: MapPoint[];
  vehicleType?: string;
}

export interface TrackSummary {
  distanceKm: number;
  durationMin: number;
}

export interface MapMatchResult {
  trackId: string;
  riderId: string;
  matched: boolean;
  reason?: 'no-valhalla';
  pointsMatched: number;
  distanceKm?: number;
  durationMin?: number;
  matchedAt: string;
}

export interface MatchedTrack extends MapMatchResult {
  points: MapPoint[];
}

export interface MapMatchKv {
  get(key: string): Promise<string | null>;
  /** Optional TTL (seconds) — Redis EX in monolith; mem KV ignores it. */
  set(key: string, value: string, ttlSec?: number): Promise<void>;
}

/** Via Valhalla /trace_route. Monolith wires fetch; tests inject fakes. */
export type ValhallaSeam = (payload: unknown) => Promise<unknown>;

export interface MapMatchDeps {
  kv: MapMatchKv;
  /** Missing → fail open (no road network). */
  viaValhalla?: ValhallaSeam;
}

const TRACK_KEY = (id: string) => `faltu:mm:track:${id}`;
const RIDER_INDEX = (riderId: string) => `faltu:mm:rider:${riderId}`;
const WINDOW_KEY = (riderId: string) => `faltu:mm:window:${riderId}`;

/** Fixes under 15m apart are the same location — merge before matching. */
export const SNAP_MIN_DISTANCE_M = 15;
export const WINDOW_MIN_FIXES = 4;

export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** MapPoint → Valhalla /trace_route shape entry (lon, not lng). */
function toShape(p: MapPoint): { lat: number; lon: number; time?: number; accuracy?: number } {
  const s: { lat: number; lon: number; time?: number; accuracy?: number } = { lat: p.lat, lon: p.lng };
  if (p.time !== undefined) s.time = p.time;
  if (p.accuracy !== undefined) s.accuracy = p.accuracy;
  return s;
}

/** /trace_route body: map_snap matching, auto costing (bike/scooter fleet). */
export function tracePayload(points: MapPoint[], costing = 'auto'): { shape: unknown[]; costing: string; shape_match: string } {
  return { shape: points.map(toShape), costing, shape_match: 'map_snap' };
}

/** Drop consecutive fixes within SNAP_MIN_DISTANCE_M (Valhalla rejects dirty traces). */
export function snapShapes(points: MapPoint[], minDistanceM = SNAP_MIN_DISTANCE_M): MapPoint[] {
  const out: MapPoint[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && haversineM(last, p) < minDistanceM) continue;
    out.push(p);
  }
  return out;
}

/** Parse /trace_route trip summary (length km, time seconds). */
export function matchSummary(raw: { trip?: { summary?: { length?: number; time?: number } } }): TrackSummary {
  const len = raw.trip?.summary?.length ?? 0;
  const sec = raw.trip?.summary?.time ?? 0;
  return { distanceKm: len, durationMin: Math.round(sec / 60) };
}

export class MapMatchService {
  private readonly kv: MapMatchKv;
  private readonly viaValhalla?: ValhallaSeam;

  constructor(deps: MapMatchDeps) {
    this.kv = deps.kv;
    this.viaValhalla = deps.viaValhalla;
  }

  async matchTrack(riderId: string, points: MapPoint[]): Promise<MapMatchResult> {
    if (!this.viaValhalla) {
      return { trackId: '', riderId, matched: false, reason: 'no-valhalla', pointsMatched: 0, matchedAt: new Date().toISOString() };
    }
    const snapped = snapShapes(points);
    let summary: TrackSummary;
    try {
      summary = matchSummary((await this.viaValhalla(tracePayload(snapped))) as { trip?: { summary?: { length?: number; time?: number } } });
    } catch {
      // Valhalla down / no tiles / edges missing — fail open, no track stored.
      return { trackId: '', riderId, matched: false, reason: 'no-valhalla', pointsMatched: 0, matchedAt: new Date().toISOString() };
    }
    const result: MatchedTrack = {
      trackId: `mm_${crypto.randomUUID().slice(0, 8)}`,
      riderId,
      matched: true,
      pointsMatched: snapped.length,
      distanceKm: summary.distanceKm,
      durationMin: summary.durationMin,
      matchedAt: new Date().toISOString(),
      points: snapped,
    };
    await this.kv.set(TRACK_KEY(result.trackId), JSON.stringify(result));
    const idx = JSON.parse((await this.kv.get(RIDER_INDEX(riderId))) ?? '[]') as string[];
    idx.push(result.trackId);
    await this.kv.set(RIDER_INDEX(riderId), JSON.stringify(idx));
    return result;
  }

  async getTrack(trackId: string): Promise<MatchedTrack | null> {
    const raw = await this.kv.get(TRACK_KEY(trackId));
    return raw ? (JSON.parse(raw) as MatchedTrack) : null;
  }

  async latestTracks(riderId: string, limit = 10): Promise<MatchedTrack[]> {
    const ids = JSON.parse((await this.kv.get(RIDER_INDEX(riderId))) ?? '[]') as string[];
    const out: MatchedTrack[] = [];
    for (const id of ids.slice(-limit)) {
      const raw = await this.kv.get(TRACK_KEY(id));
      if (raw) out.push(JSON.parse(raw) as MatchedTrack);
    }
    return out;
  }
}

/** Per-rider fix window: push location.ping fixes; drain when ≥ 4 ready. */
export class MatchWindow {
  private readonly kv: MapMatchKv;
  /** Window keys expire so a rider stalling under 4 fixes cannot leak them. */
  private readonly windowTtlSec: number;

  constructor(kv: MapMatchKv, opts: { windowTtlSec?: number } = {}) {
    this.kv = kv;
    this.windowTtlSec = opts.windowTtlSec ?? 600;
  }

  async push(fix: { riderId: string } & MapPoint): Promise<void> {
    const buf = JSON.parse((await this.kv.get(WINDOW_KEY(fix.riderId))) ?? '[]') as MapPoint[];
    buf.push(fix);
    await this.kv.set(WINDOW_KEY(fix.riderId), JSON.stringify(buf), this.windowTtlSec);
  }

  async fixes(riderId: string): Promise<MapPoint[]> {
    return JSON.parse((await this.kv.get(WINDOW_KEY(riderId))) ?? '[]') as MapPoint[];
  }

  async isReady(riderId: string): Promise<boolean> {
    return (await this.fixes(riderId)).length >= WINDOW_MIN_FIXES;
  }

  /** Returns fixes sorted by time and clears the window. */
  async drain(riderId: string): Promise<MapPoint[]> {
    const fixes = await this.fixes(riderId);
    const t = (p: MapPoint) => p.time ?? (p.updatedAt ? Date.parse(p.updatedAt) / 1000 : 0);
    fixes.sort((a, b) => t(a) - t(b));
    await this.kv.set(WINDOW_KEY(riderId), '[]');
    return fixes;
  }
}

/** In-memory KV for tests/dev. */
export function memMapMatchKv(): MapMatchKv {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
  };
}
export { mapMatchRoutes } from './routes.js';
export type { MapMatchRouteDeps } from './routes.js';
