import { describe, it, expect } from 'vitest';
import { createFraudTracker, BLACKLIST_FRAUD_COUNT } from './fraud-tracker.js';

const memKv = () => {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    set: async (k: string, v: string) => void m.set(k, v),
    dump: () => m,
  };
};

describe('D.1 — per-buyer fraud tracker (feeds the guard blacklist)', () => {
  it('records events and reports the count', async () => {
    const kv = memKv();
    const t = createFraudTracker({ kv });
    await t.recordFraudEvent('buyer-1', 'fake_claim');
    await t.recordFraudEvent('buyer-1', 'fake_claim');
    expect(await t.fraudCount('buyer-1')).toBe(2);
    expect(await t.isBlacklisted('buyer-1')).toBe(false);
    await t.recordFraudEvent('buyer-1', 'fake_claim');
    expect(await t.isBlacklisted('buyer-1')).toBe(true);
  });

  it('blacklist constant matches the guard threshold', () => {
    expect(BLACKLIST_FRAUD_COUNT).toBe(3);
  });
});