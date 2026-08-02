import { createHmac } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  verifyPartnerWebhook,
  checkRateLimit,
  negotiateVersion,
  detectVolumeAnomaly,
  TIER_LIMITS_PER_MIN,
} from './index.js';

describe('partners', () => {
  it('verifyPartnerWebhook accepts valid HMAC-SHA256 signature', () => {
    const secret = 's3cret';
    const body = '{"orderId":"o1"}';
    const good = createHmacDigest(secret, body);
    expect(verifyPartnerWebhook(secret, body, `sha256=${good}`)).toBe(true);
    expect(verifyPartnerWebhook(secret, body, `sha256=${'0'.repeat(64)}`)).toBe(false);
    expect(verifyPartnerWebhook(secret, body, undefined)).toBe(false);
  });

  it('checkRateLimit allows within tier and blocks over', async () => {
    let count = 0;
    const kv = { incr: async () => ++count };
    const r1 = await checkRateLimit(kv, 'p1', 'tier1');
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(TIER_LIMITS_PER_MIN.tier1 - 1);
    count = TIER_LIMITS_PER_MIN.tier1 + 1;
    const r2 = await checkRateLimit(kv, 'p1', 'tier1');
    expect(r2.allowed).toBe(false);
    expect(r2.retryAfterSeconds).toBe(60);
    // tier2 has a higher ceiling
    const r3 = await checkRateLimit(kv, 'p2', 'tier2');
    expect(r3.allowed).toBe(true);
  });

  it('negotiateVersion picks requested, falls back to latest', () => {
    const supported = ['2026-11', '2026-10'] as const;
    expect(negotiateVersion('2026-10', supported)).toBe('2026-10');
    expect(negotiateVersion('2025-01', supported)).toBe('2026-11');
    expect(negotiateVersion(undefined, supported)).toBe('2026-11');
  });

  it('detectVolumeAnomaly flags 3σ outliers, not noise', () => {
    const history = [100, 101, 99, 100, 102, 100, 101];
    expect(detectVolumeAnomaly(history, 100).anomalous).toBe(false);
    expect(detectVolumeAnomaly(history, 500).anomalous).toBe(true);
    expect(detectVolumeAnomaly([], 5).anomalous).toBe(false);
    expect(detectVolumeAnomaly([10], 10).anomalous).toBe(false);
  });
});

function createHmacDigest(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}
