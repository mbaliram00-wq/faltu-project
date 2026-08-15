/**
 * Pick-path optimization (Roadmap Phase 5 — Dark Store Robotics, picker-
 * workflow core): sequence picks for minimum travel across ambient/chilled/
 * frozen zones. Pure math, AMR-agnostic — drives both manual picker
 * worklists and (later) AMR tote commands. gRPC/Redpanda transport is a
 * later seam.
 */

export type Zone = 'ambient' | 'chilled' | 'frozen';

export interface PickItem {
  productId: string;
  /** (x, y) grid position in the store layout */
  x: number;
  y: number;
  zone: Zone;
  /** units to pick at this location */
  quantity: number;
}

export interface Layout {
  /** zone origin offsets (cold zones cluster together) */
  zoneOrigin: Record<Zone, { x: number; y: number }>;
}

/** Manhattan distance on the store grid. */
export function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Item position including zone origin. */
export function itemPos(layout: Layout, item: PickItem): { x: number; y: number } {
  const o = layout.zoneOrigin[item.zone];
  return { x: o.x + item.x, y: o.y + item.y };
}

export interface PickSequence {
  /** product ids in pick order */
  items: PickItem[];
  /** total travel distance (grid units) including return to start */
  totalDistance: number;
  /** zone transition count (cold-chain walking: minimize) */
  zoneTransitions: number;
  /** per-zone run groups (consecutive picks in same zone) */
  runs: { zone: Zone; count: number }[];
}

/**
 * Greedy nearest-neighbor TSP from the start position. Not globally optimal
 * (ponytail: fine at dark-store scale ≤ ~60 picks; 2-opt swap lands when
 * pick lists exceed that).
 */
export function sequencePicks(
  layout: Layout,
  items: PickItem[],
  start: { x: number; y: number } = { x: 0, y: 0 },
): PickSequence {
  const remaining = [...items];
  const out: PickItem[] = [];
  let current = start;
  let totalDistance = 0;
  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < remaining.length; i++) {
      const d = dist(current, itemPos(layout, remaining[i]!));
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const next = remaining.splice(bestIdx, 1)[0]!;
    out.push(next);
    totalDistance += bestD;
    current = itemPos(layout, next);
  }
  totalDistance += dist(current, start); // return to dock
  let zoneTransitions = 0;
  const runs: { zone: Zone; count: number }[] = [];
  for (const item of out) {
    const last = runs[runs.length - 1];
    if (last && last.zone === item.zone) {
      last.count += 1;
    } else {
      if (last) zoneTransitions += 1;
      runs.push({ zone: item.zone, count: 1 });
    }
  }
  return { items: out, totalDistance, zoneTransitions, runs };
}

/**
 * Zone-clustered sequencing: frozen → chilled → ambient in sorted order
 * (no nearest-neighbor reorder — that would break zone runs). Cold-chain
 * walking done in one pass per zone.
 */
export function sequenceByZone(layout: Layout, items: PickItem[]): PickSequence {
  const zoneOrder: Zone[] = ['frozen', 'chilled', 'ambient'];
  const byZone = new Map<Zone, PickItem[]>();
  for (const item of items) {
    const list = byZone.get(item.zone) ?? [];
    list.push(item);
    byZone.set(item.zone, list);
  }
  // B.2 — within each zone, walk in shelf-adjacent order (greedy NN from the
  // current position); zone runs stay contiguous so the chain is walked once.
  const ordered: PickItem[] = [];
  let current = { x: 0, y: 0 };
  let totalDistance = 0;
  const runs: { zone: Zone; count: number }[] = [];
  for (const zone of zoneOrder) {
    const remaining = byZone.get(zone) ?? [];
    byZone.delete(zone);
    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestD = Number.POSITIVE_INFINITY;
      for (let i = 0; i < remaining.length; i++) {
        const d = dist(current, itemPos(layout, remaining[i]!));
        if (d < bestD) {
          bestD = d;
          bestIdx = i;
        }
      }
      const next = remaining.splice(bestIdx, 1)[0]!;
      ordered.push(next);
      totalDistance += bestD;
      current = itemPos(layout, next);
      const last = runs[runs.length - 1];
      if (last && last.zone === next.zone) last.count += 1;
      else runs.push({ zone: next.zone, count: 1 });
    }
  }
  // Zones outside the canonical order (new aisles) must still be picked —
  // walk them last rather than silently dropping the SKUs.
  for (const [zone, remaining] of byZone) {
    const origin = layout.zoneOrigin[zone] ?? { x: 0, y: 0 };
    for (const next of remaining) {
      ordered.push(next);
      const pos = { x: origin.x + next.x, y: origin.y + next.y };
      totalDistance += dist(current, pos);
      current = pos;
      const last = runs[runs.length - 1];
      if (last && last.zone === zone) last.count += 1;
      else runs.push({ zone, count: 1 });
    }
  }
  totalDistance += dist(current, { x: 0, y: 0 }); // return to dock
  return {
    items: ordered,
    totalDistance,
    zoneTransitions: Math.max(0, runs.length - 1),
    runs,
  };
}

export interface BatchResult {
  batches: { pickIds: string[]; distance: number }[];
  totalDistance: number;
}

/**
 * Greedy order batching: pack orders into batches of ≤ maxBatchSize items,
 * preferring orders that share zones (fewer zone hops, shorter paths).
 */
export function batchOrders(opts: {
  layout: Layout;
  orders: { orderId: string; items: PickItem[] }[];
  maxBatchSize?: number;
}): BatchResult {
  const maxBatchSize = opts.maxBatchSize ?? 12;
  const batches: { pickIds: string[]; distance: number }[] = [];
  const remaining = opts.orders.map((o, i) => ({
    idx: i,
    zones: new Set(o.items.map((it) => it.zone)),
    items: o.items,
  }));
  let totalDistance = 0;
  while (remaining.length > 0) {
    const first = remaining.shift()!;
    const batch: PickItem[] = [...first.items];
    const batchZones = new Set(first.zones);
    // greedily add orders sharing the most zones
    let progressed = true;
    while (batch.length < maxBatchSize && progressed) {
      progressed = false;
      let best = -1;
      let bestOverlap = 0;
      for (let i = 0; i < remaining.length; i++) {
        if (batch.length + remaining[i]!.items.length > maxBatchSize) continue;
        const overlap = [...remaining[i]!.zones].filter((z) => batchZones.has(z)).length;
        if (overlap > bestOverlap) {
          bestOverlap = overlap;
          best = i;
        }
      }
      if (best >= 0) {
        const picked = remaining.splice(best, 1)[0]!;
        batch.push(...picked.items);
        picked.zones.forEach((z) => batchZones.add(z));
        progressed = true;
      }
    }
    const seq = sequenceByZone(opts.layout, batch);
    batches.push({ pickIds: batch.map((b) => b.productId), distance: seq.totalDistance });
    totalDistance += seq.totalDistance;
  }
  return { batches, totalDistance };
}

/** Travel savings of batching vs picking every order separately. */
export function batchingSavings(batched: BatchResult, solo: BatchResult): number {
  if (solo.totalDistance === 0) return 0;
  return Math.round(((solo.totalDistance - batched.totalDistance) / solo.totalDistance) * 100);
}

/** S2.7 — Dynamic re-route: drop skipped items and recompute the sequence. */
export function reroutePickPath(
  layout: Layout,
  seq: PickSequence,
  skippedProductIds: string[],
): PickSequence {
  const remaining = seq.items.filter((i) => !skippedProductIds.includes(i.productId));
  if (remaining.length === seq.items.length) return seq;
  return sequenceByZone(layout, remaining);
}

export interface ColdChainItem extends PickItem {
  coldChain: boolean;
}

export interface ColdChainSequence extends PickSequence {
  items: ColdChainItem[];
}

/** S2.8 — Cold-chain flag for the picker UI highlight (zone runs stay contiguous). */
export function flagColdChain(seq: PickSequence): ColdChainSequence {
  return {
    ...seq,
    items: seq.items.map((i) => ({ ...i, coldChain: i.zone !== 'ambient' })),
  };
}

export { pickpathRoutes } from './routes.js';
export { roboticsRoutes } from './robotics-routes.js';
export type { RoboticsRouteDeps } from './robotics-routes.js';
export type { PickpathRouteDeps } from './routes.js';
export {
  automationTier,
  requiredFleetSize,
  fleetCapacityPicksHr,
  capacityRatio,
  AmrFleetService,
  memAmrKv,
} from './robotics.js';
export type { AmrRobot, FleetPlan, TelemetrySample, AmrKv, TierSpec, RobotStatus, AutomationTier } from './robotics.js';
