/**
 * Category Expansion Platform (Roadmap Phase 4) — partner framework primitives:
 * webhook HMAC verification, tiered rate limits, API contract versioning,
 * volume anomaly detection (3σ vs 7-day rolling mean). Pure functions, no deps.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Tier 1 (regulated: LPG, pharmacy) 500 req/min; Tier 2 (standard) 2000 req/min. */
export const TIER_LIMITS_PER_MIN: Record<'tier1' | 'tier2', number> = {
  tier1: 500,
  tier2: 2000,
};

export function verifyPartnerWebhook(
  secret: string,
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
): boolean {
  if (!signatureHeader) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader.replace(/^sha256=/, ''));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface RateLimitKv {
  /** increment counter, return new value; ttlSeconds resets window. */
  incr(key: string, ttlSeconds: number): Promise<number>;
}

/** Fixed-window per-partner limit. Returns {allowed, remaining, retryAfterSeconds}. */
export async function checkRateLimit(
  kv: RateLimitKv,
  partnerId: string,
  tier: keyof typeof TIER_LIMITS_PER_MIN,
  now = Date.now(),
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const limit = TIER_LIMITS_PER_MIN[tier];
  const windowSeconds = 60;
  const current = await kv.incr(`partner:rl:${partnerId}:${Math.floor(now / 60_000)}`, windowSeconds);
  const remaining = Math.max(0, limit - current);
  if (current > limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 60 };
  }
  return { allowed: true, remaining, retryAfterSeconds: 0 };
}

/**
 * API contract versioning: Accept-Version header, parallel support for the
 * latest 2 versions, breaking changes bump the version.
 */
export function negotiateVersion(
  acceptHeader: string | undefined,
  supported: readonly string[],
): string {
  const wanted = acceptHeader?.trim() ?? supported[0] ?? '';
  if (supported.includes(wanted)) return wanted;
  // 406-eligible list for middleware to report; latest supported wins on miss
  return supported[0] ?? '';
}

export interface AnomalyResult {
  mean: number;
  std: number;
  z: number;
  anomalous: boolean;
}

/**
 * 3σ anomaly detection on a 7-day rolling mean: |today − mean| > 3σ → flag.
 * Empty/single-point history returns anomalous=false (insufficient data).
 */
export function detectVolumeAnomaly(history: number[], today: number): AnomalyResult {
  if (history.length < 2) {
    return { mean: today, std: 0, z: 0, anomalous: false };
  }
  const mean = history.reduce((a, b) => a + b, 0) / history.length;
  const variance =
    history.reduce((acc, v) => acc + (v - mean) ** 2, 0) / history.length;
  const std = Math.sqrt(variance);
  if (std === 0) {
    return { mean, std: 0, z: 0, anomalous: today !== mean };
  }
  const z = (today - mean) / std;
  return { mean, std, z, anomalous: Math.abs(z) > 3 };
}
