import { describe, expect, it } from 'vitest';
import { OFFER_GONE_CODES, mergeOffers, offerState } from './offer-state.js';
const future = () => new Date(Date.now() + 60_000).toISOString();
const past = () => new Date(Date.now() - 60_000).toISOString();
describe('mergeOffers', () => {
    it('unions offers across two snapshots', () => {
        const prev = [{ orderId: 'a', status: 'OFFERED', expiresAt: future() }];
        const next = [{ orderId: 'b', status: 'OFFERED', expiresAt: future() }];
        expect(mergeOffers(prev, next).map((o) => o.orderId).sort()).toEqual(['a', 'b']);
    });
    it('does not resurrect an offer missing from the newer list when already expired', () => {
        const prev = [{ orderId: 'a', status: 'OFFERED', expiresAt: past() }];
        expect(mergeOffers(prev, []).length).toBe(0);
    });
    it('keeps a locally-known actionable offer absent from a stale next list', () => {
        const prev = [{ orderId: 'a', status: 'OFFERED', expiresAt: future() }];
        expect(mergeOffers(prev, []).map((o) => o.orderId)).toEqual(['a']);
    });
    it('prefers the newer createdAt on conflict', () => {
        const old = { orderId: 'a', status: 'OFFERED', expiresAt: future(), createdAt: '2026-10-01T00:00:00Z' };
        const fresh = { orderId: 'a', status: 'OFFERED', expiresAt: future(), createdAt: '2026-10-12T00:00:00Z' };
        expect(mergeOffers([old], [fresh])[0]).toBe(fresh);
        expect(mergeOffers([fresh], [old])[0]).toBe(fresh);
    });
    it('dedupes by orderId', () => {
        const rows = [
            { orderId: 'a', status: 'OFFERED', expiresAt: future() },
            { orderId: 'a', status: 'OFFERED', expiresAt: future() },
        ];
        expect(mergeOffers(rows, []).length).toBe(1);
    });
});
describe('offer gone codes', () => {
    it('covers the conflict responses the dispatch service returns', () => {
        for (const c of ['OFFER_TAKEN', 'OFFER_EXPIRED', 'OFFER_NOT_OPEN']) {
            expect(OFFER_GONE_CODES.has(c)).toBe(true);
        }
        expect(OFFER_GONE_CODES.has('NETWORK')).toBe(false);
    });
    it('maps server statuses to terminal UI states', () => {
        expect(offerState('WITHDRAWN')).toBe('REASSIGNED');
        expect(offerState('EXPIRED')).toBe('EXPIRED');
        expect(offerState('DECLINED')).toBe('REJECTED');
    });
});
//# sourceMappingURL=offer-state.test.js.map