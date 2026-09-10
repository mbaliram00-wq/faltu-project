/** D.1 — per-buyer fraud history feeding the return-fraud-guard blacklist
 *  input. Redis keyspace `faltu:fraud:*` per repo convention; kv injected. */

import type { StringKv } from '@faltu/utils/kv';

export const BLACKLIST_FRAUD_COUNT = 3;

export type FraudTrackerKv = StringKv;

export interface FraudTracker {
  recordFraudEvent: (buyerId: string, event: string) => Promise<void>;
  fraudCount: (buyerId: string) => Promise<number>;
  isBlacklisted: (buyerId: string) => Promise<boolean>;
}

const keyFor = (buyerId: string) => `faltu:fraud:buyer:${buyerId}`;

export function createFraudTracker(opts: { kv: FraudTrackerKv }): FraudTracker {
  const { kv } = opts;
  const fraudCount = async (buyerId: string): Promise<number> => Number((await kv.get(keyFor(buyerId))) ?? 0);
  return {
    fraudCount,
    async recordFraudEvent(buyerId) {
      const next = (await fraudCount(buyerId)) + 1;
      await kv.set(keyFor(buyerId), String(next));
    },
    async isBlacklisted(buyerId) {
      return (await fraudCount(buyerId)) >= BLACKLIST_FRAUD_COUNT;
    },
  };
}
