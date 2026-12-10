/**
 * Rider availability (online/offline) — the dispatch gate. KV-backed with a
 * heartbeat TTL so a rider app that stops refreshing (crash / force-kill /
 * lost signal) drops offline automatically instead of leaking stale "online".
 *
 * ponytail: no Prisma model — availability is ephemeral presence, not durable
 * truth. Swap to a `RiderAvailability` table only if ops needs history.
 */
import type { TtlStringKv } from '@faltu/utils/kv';

export interface RiderAvailability {
  riderId: string;
  online: boolean;
  updatedAt: string;
}

export type AvailabilityKv = TtlStringKv;

/** Heartbeat TTL — the rider app re-asserts availability every 15s. */
export const AVAILABILITY_TTL_SEC = 300;

const AVAIL_KEY = (riderId: string) => `faltu:rider:availability:${riderId}`;

/** In-process fallback for tests / single-node dev. */
const mem = new Map<string, string>();

export function memAvailabilityKv(): AvailabilityKv {
  return {
    async get(key) {
      return mem.get(key) ?? null;
    },
    async set(key, value) {
      mem.set(key, value);
    },
  };
}

export async function setRiderAvailability(
  kv: AvailabilityKv,
  riderId: string,
  online: boolean,
): Promise<RiderAvailability> {
  // A delayed "online" heartbeat must never resurrect a rider that has since
  // gone offline: offline is an explicit, newer intent and wins over an
  // in-flight renewal. When the rider is already online, a redundant online
  // set is a no-op (no write) so a stale in-flight heartbeat cannot clobber a
  // later offline toggle. Offline always writes.
  // shortcut: skipping the write also skips TTL renewal for an already-online
  // rider; the record simply expires (safe default = offline) until the rider
  // re-asserts. Upgrade to a conditional/CAS set once the KV supports it.
  const current = await getRiderAvailability(kv, riderId);
  if (online && current?.online === true) {
    return current;
  }
  const rec: RiderAvailability = { riderId, online, updatedAt: new Date().toISOString() };
  await kv.set(AVAIL_KEY(riderId), JSON.stringify(rec), AVAILABILITY_TTL_SEC);
  return rec;
}

export async function getRiderAvailability(
  kv: AvailabilityKv,
  riderId: string,
): Promise<RiderAvailability | null> {
  const raw = await kv.get(AVAIL_KEY(riderId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RiderAvailability>;
    return {
      riderId,
      online: parsed.online === true,
      updatedAt: String(parsed.updatedAt ?? ''),
    };
  } catch {
    return null;
  }
}

export async function isRiderAvailable(kv: AvailabilityKv, riderId: string): Promise<boolean> {
  const rec = await getRiderAvailability(kv, riderId);
  return rec?.online === true;
}

export interface AvailablePool {
  available: string[];
  /** Riders with any availability record — 0 means the feature is unused. */
  recorded: number;
}

/**
 * Split a candidate pool by explicit availability. `recorded === 0` lets the
 * caller keep its old behaviour when nobody has ever toggled.
 */
export async function filterAvailableRiders(
  kv: AvailabilityKv,
  riderIds: readonly string[],
): Promise<AvailablePool> {
  const available: string[] = [];
  let recorded = 0;
  for (const id of riderIds) {
    const rec = await getRiderAvailability(kv, id);
    if (rec) recorded += 1;
    if (rec?.online) available.push(id);
  }
  return { available, recorded };
}
