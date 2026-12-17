/**
 * Rider availability (online/offline) — the dispatch gate. KV-backed with a
 * heartbeat TTL so a rider app that stops refreshing (crash / force-kill /
 * lost signal) drops offline automatically instead of leaking stale "online".
 *
 * Presence is ephemeral, not durable truth. Writes that can clobber a newer
 * state use the KV's atomic compare-and-set/set-if-absent primitives; a
 * process-local lock would not be correct across API replicas.
 */
import type { TtlStringKv } from '@faltu/utils/kv';

export interface RiderAvailability {
  riderId: string;
  online: boolean;
  updatedAt: string;
}

/**
 * KV surface used for presence. Production Redis implements both atomic
 * primitives; simpler adapters may omit them, in which case renewal keeps the
 * legacy safe no-write behaviour (presence expires rather than being renewed).
 */
export interface AvailabilityKv extends TtlStringKv {
  /** SET key value EX ttl only when the current value is exactly `expected`. */
  compareAndSet?(key: string, expected: string, value: string, ttlSec: number): Promise<boolean>;
  /** SET key value EX ttl only when the key does not exist. */
  setNx?(key: string, value: string, ttlSec: number): Promise<boolean>;
}

/** Heartbeat TTL — the rider app re-asserts availability every 60s. */
export const AVAILABILITY_TTL_SEC = 300;

const AVAIL_KEY = (riderId: string) => `faltu:rider:availability:${riderId}`;

/**
 * `explicit` is a rider toggle and may create/override presence. `heartbeat`
 * only renews an existing online record for the rider (any live session, so a
 * refresh or second device cannot strand it) and never resurrects offline or
 * expired presence.
 */
export type AvailabilityIntent = 'explicit' | 'heartbeat';

export interface AvailabilityChangeOptions {
  intent?: AvailabilityIntent;
  /**
   * Authenticated session tag recorded with presence for audit only. It never
   * gates renewal: presence is rider-level, so a token refresh or a second
   * device must not strand it.
   */
  fence?: string;
}

interface StoredAvailability extends RiderAvailability {
  sid?: string;
}

/** In-process fallback for tests / single-node dev. Honours the TTL. */
const mem = new Map<string, { value: string; expiresAt: number }>();

export function memAvailabilityKv(): AvailabilityKv {
  const read = (key: string): string | null => {
    const entry = mem.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      mem.delete(key);
      return null;
    }
    return entry.value;
  };
  const write = (key: string, value: string, ttlSec: number): void => {
    mem.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 });
  };
  return {
    async get(key) {
      return read(key);
    },
    async set(key, value, ttlSec) {
      write(key, value, ttlSec);
    },
    async compareAndSet(key, expected, value, ttlSec) {
      if (read(key) !== expected) return false;
      write(key, value, ttlSec);
      return true;
    },
    async setNx(key, value, ttlSec) {
      if (read(key) !== null) return false;
      write(key, value, ttlSec);
      return true;
    },
  };
}

function parseStored(riderId: string, raw: string | null): StoredAvailability | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAvailability>;
    return {
      riderId,
      online: parsed.online === true,
      updatedAt: String(parsed.updatedAt ?? ''),
      ...(typeof parsed.sid === 'string' ? { sid: parsed.sid } : {}),
    };
  } catch {
    return null;
  }
}

function toPublic(stored: StoredAvailability): RiderAvailability {
  return { riderId: stored.riderId, online: stored.online, updatedAt: stored.updatedAt };
}

function encode(
  riderId: string,
  online: boolean,
  fence: string | undefined,
): string {
  return JSON.stringify({
    riderId,
    online,
    updatedAt: new Date().toISOString(),
    ...(fence ? { sid: fence } : {}),
  } satisfies StoredAvailability);
}

export async function setRiderAvailability(
  kv: AvailabilityKv,
  riderId: string,
  online: boolean,
  options: AvailabilityChangeOptions = {},
): Promise<RiderAvailability> {
  const key = AVAIL_KEY(riderId);
  const intent = options.intent ?? 'explicit';

  // Explicit offline always writes: it is newer intent than any renewal.
  if (!online) {
    const raw = encode(riderId, false, options.fence);
    await kv.set(key, raw, AVAILABILITY_TTL_SEC);
    return toPublic(parseStored(riderId, raw)!);
  }

  // State this request observed when it started. A toggle that began while
  // online is only a renewal; if a newer offline appears during a retry, that
  // newer intent must win or an older in-flight toggle could undo an
  // acknowledged offline action.
  const initialRaw = await kv.get(key);
  const startedOnline = parseStored(riderId, initialRaw)?.online === true;

  for (let attempt = 0; attempt < 3; attempt++) {
    const raw = attempt === 0 ? initialRaw : await kv.get(key);
    const current = parseStored(riderId, raw);
    const next = encode(riderId, true, options.fence);

    if (current?.online === true) {
      // Presence is rider-level, so any authenticated session of this rider
      // may keep it alive (refresh rotates the token; a second device logs in
      // separately). Renew only while the exact record we read is still
      // current, so a delayed heartbeat cannot overwrite a later offline.
      if (!kv.compareAndSet) return toPublic(current);
      if (await kv.compareAndSet(key, raw!, next, AVAILABILITY_TTL_SEC)) {
        return toPublic(parseStored(riderId, next)!);
      }
      continue; // state changed under us — re-read and decide again
    }

    // Heartbeat never flips offline/absent/corrupt presence back online.
    if (intent === 'heartbeat') {
      return current ? toPublic(current) : { riderId, online: false, updatedAt: '' };
    }

    if (current) {
      // Explicit offline is newer intent than this request observed. Only the
      // exact record seen at start may be flipped (atomically); a different
      // offline record arrived later and wins, so never overwrite it.
      if (raw !== initialRaw) return toPublic(current);
      if (!kv.compareAndSet) {
        // Legacy fallback for adapters without CAS (unchanged record only).
        await kv.set(key, next, AVAILABILITY_TTL_SEC);
        return toPublic(parseStored(riderId, next)!);
      }
      if (await kv.compareAndSet(key, raw!, next, AVAILABILITY_TTL_SEC)) {
        return toPublic(parseStored(riderId, next)!);
      }
      continue; // changed under us — re-read and apply the changed-record rules
    }

    // No parsed record: absent, or corrupt (raw still exists).
    if (raw !== null) {
      // Unchanged corrupt: CAS-replace the exact record this request saw, or
      // it would block setNx and wedge the rider offline for the TTL. A
      // corrupt record that appeared/changed since observation is a newer
      // write — fail closed rather than blind-replacing it; a later toggle
      // observes that exact record and may CAS it.
      if (raw !== initialRaw) return { riderId, online: false, updatedAt: '' };
      if (!kv.compareAndSet) {
        await kv.set(key, next, AVAILABILITY_TTL_SEC);
        return toPublic(parseStored(riderId, next)!);
      }
      if (await kv.compareAndSet(key, raw, next, AVAILABILITY_TTL_SEC)) {
        return toPublic(parseStored(riderId, next)!);
      }
      continue;
    }

    // Absent now. A toggle that started online is only a renewal: if the
    // presence expired mid-flight it must never be recreated. Started
    // absent/offline/corrupt has no newer record to respect, so create.
    if (startedOnline) return { riderId, online: false, updatedAt: '' };
    if (kv.setNx) {
      if (await kv.setNx(key, next, AVAILABILITY_TTL_SEC)) {
        return toPublic(parseStored(riderId, next)!);
      }
      continue; // a concurrent writer won — re-read; newer offline wins there
    }
    // Legacy fallback for adapters without setNx.
    await kv.set(key, next, AVAILABILITY_TTL_SEC);
    return toPublic(parseStored(riderId, next)!);
  }

  // Lost every CAS race: report the authoritative current state, never a
  // fabricated online result.
  const final = parseStored(riderId, await kv.get(key));
  return final ? toPublic(final) : { riderId, online: false, updatedAt: '' };
}

export async function getRiderAvailability(
  kv: AvailabilityKv,
  riderId: string,
): Promise<RiderAvailability | null> {
  const stored = parseStored(riderId, await kv.get(AVAIL_KEY(riderId)));
  return stored ? toPublic(stored) : null;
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
 * caller keep its old behaviour when nobody has ever toggled. A KV read error
 * propagates so dispatch fails closed instead of treating every rider as
 * unrecorded/available.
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
