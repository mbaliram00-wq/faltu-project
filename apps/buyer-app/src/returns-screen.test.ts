import { describe, it, expect } from 'vitest';
import { validateReturn, returnWindow } from './returns-screen.js';

describe('returns screen', () => {
  const draft = {
    orderId: 'o1',
    reason: 'damaged' as const,
    itemIds: ['i1'],
    note: '',
    photoUrls: [],
  };

  it('rejects an empty item selection', () => {
    const v = validateReturn({ ...draft, itemIds: [] });
    expect(v.ok).toBe(false);
    expect(v.errors.some((e) => /item/i.test(e))).toBe(true);
  });

  it('rejects oversized notes', () => {
    const v = validateReturn({ ...draft, note: 'x'.repeat(501) });
    expect(v.ok).toBe(false);
    expect(v.errors.some((e) => /note/i.test(e))).toBe(true);
  });

  it('caps photo count at 3 and only accepts image MIME prefixes', () => {
    const ok = validateReturn({ ...draft, photoUrls: ['data:image/jpeg;base64,AAA'] });
    expect(ok.ok).toBe(true);
    const tooMany = validateReturn({
      ...draft,
      photoUrls: ['data:image/jpeg;base64,a', 'data:image/jpeg;base64,b', 'data:image/jpeg;base64,c', 'data:image/jpeg;base64,d'],
    });
    expect(tooMany.ok).toBe(false);
    const bad = validateReturn({ ...draft, photoUrls: ['data:application/pdf;base64,xxx'] });
    expect(bad.ok).toBe(false);
  });

  it('window helper counts days remaining + flips to expired past the limit', () => {
    const delivered = new Date('2026-08-20T10:00:00Z').getTime();
    const w1 = returnWindow(new Date(delivered).toISOString(), delivered + 3 * 86_400_000);
    expect(w1.daysRemaining).toBe(4);
    expect(w1.expired).toBe(false);
    const w2 = returnWindow(new Date(delivered).toISOString(), delivered + 10 * 86_400_000);
    expect(w2.expired).toBe(true);
    expect(w2.daysRemaining).toBe(0);
  });
});
