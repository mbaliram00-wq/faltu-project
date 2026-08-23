/**
 * Infrastructure module for bounded TTL event windows (fraud VelocityCounter
 * windows, DPoP-adjacent histories) over a plain string KV. Fail-open by
 * design — corrupt/missing payloads degrade to an empty window, never throw;
 * Redis hiccups must not break checkout/fraud paths.
 */

export interface WindowKvAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
}

/** Envelope stamps the push instant so windows can cutoff-filter on read. */
interface Envelope<T> {
  at: string;
  item: T;
}

/** Parse-or-[]: corrupt JSON, non-arrays and non-envelope entries all drop out. */
function parseEnvelopes<T>(raw: string | null): Envelope<T>[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is Envelope<T> => typeof e === 'object' && e !== null && 'item' in e,
    );
  } catch {
    return []; // corrupt payload — fail open
  }
}

/** Append item to the capped window at key, refreshing its TTL. */
export async function pushWindowItem<T>(
  kv: WindowKvAdapter,
  key: string,
  item: T,
  opts: { ttlSec: number; cap: number },
): Promise<void> {
  const envelopes = parseEnvelopes<T>(await kv.get(key));
  envelopes.push({ at: new Date().toISOString(), item });
  await kv.set(key, JSON.stringify(envelopes.slice(-opts.cap)), opts.ttlSec);
}

/** All items in the window, oldest first. */
export async function windowItems<T>(kv: WindowKvAdapter, key: string): Promise<T[]> {
  return parseEnvelopes<T>(await kv.get(key)).map((e) => e.item);
}

/** Items pushed at or after cutoffMs (epoch ms), oldest first. */
export async function windowItemsSince<T>(
  kv: WindowKvAdapter,
  key: string,
  cutoffMs: number,
): Promise<T[]> {
  return parseEnvelopes<T>(await kv.get(key))
    .filter((e) => Date.parse(e.at) >= cutoffMs)
    .map((e) => e.item);
}
