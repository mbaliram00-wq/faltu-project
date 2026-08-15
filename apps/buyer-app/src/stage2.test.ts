import { describe, it, expect } from 'vitest';
import { contextualChips } from './contextual-chips.js';
import { challengeCard } from './challenge-card.js';
import { streakBar, tierBadge } from './streak-tier.js';
import { substitutionCard } from './substitution-card.js';
import { addAfterCheckoutVisible } from './after-checkout.js';

describe('S2.1 — contextual home chips', () => {
  it('morning → breakfast chip', () => {
    expect(contextualChips(9, 3).map((c) => c.id)).toContain('breakfast');
  });

  it('afternoon → lunch chip', () => {
    expect(contextualChips(14, 3).map((c) => c.id)).toContain('lunch');
  });

  it('evening → snacks chip', () => {
    expect(contextualChips(21, 3).map((c) => c.id)).toContain('snacks');
  });

  it('weekend gets a family-variant chip label', () => {
    const sat = contextualChips(11, 6);
    const lunch = sat.find((c) => c.id === 'lunch');
    expect(lunch?.label).toBe('Family lunch');
  });

  it('weekday gets a solo-variant label', () => {
    const wed = contextualChips(11, 3);
    const lunch = wed.find((c) => c.id === 'lunch');
    expect(lunch?.label).toBe('Lunch');
  });

  it('returns stable chip ids for routing', () => {
    const chips = contextualChips(9, 3);
    expect(chips.every((c) => c.id && c.label)).toBe(true);
  });
});

describe('S2.2 — order challenge card', () => {
  it('builds a card from a campaign', () => {
    const card = challengeCard({
      id: 'c1',
      title: 'Order 3× this week',
      goal: 3,
      completed: 2,
      rewardPaisa: 5000,
      endsAt: '2026-08-20T18:00:00Z',
      now: '2026-08-14T10:00:00Z',
    });
    expect(card.title).toBe('Order 3× this week');
    expect(card.progressPct).toBe(67);
    expect(card.rewardText).toBe('₹50 off');
    expect(card.expiresInDays).toBe(6);
  });

  it('clamps progress at 100%', () => {
    const card = challengeCard({
      id: 'c1',
      title: 'x',
      goal: 2,
      completed: 5,
      rewardPaisa: 1000,
      endsAt: '2026-08-20T00:00:00Z',
      now: '2026-08-14T00:00:00Z',
    });
    expect(card.progressPct).toBe(100);
  });

  it('rejects a completed count above goal', () => {
    expect(() =>
      challengeCard({
        id: 'c1',
        title: 'x',
        goal: 0,
        completed: 1,
        rewardPaisa: 1000,
        endsAt: '2026-08-20T00:00:00Z',
        now: '2026-08-14T00:00:00Z',
      }),
    ).toThrow(/goal/);
  });
});

describe('S2.3 — streak bar & tier badge', () => {
  it('labels a streak', () => {
    expect(streakBar(3)).toMatchObject({ days: 3, label: '3-day streak' });
  });

  it('predicts the next milestone', () => {
    const bar = streakBar(4);
    expect(bar.nextMilestone).toBe(5);
    expect(bar.bonusLabel).toContain('tomorrow');
  });

  it('rejects a negative streak', () => {
    expect(() => streakBar(-1)).toThrow(/streak/);
  });

  it('maps spend to tiers', () => {
    expect(tierBadge(0).tier).toBe('bronze');
    expect(tierBadge(25_000).tier).toBe('silver');
    expect(tierBadge(120_000).tier).toBe('gold');
  });

  it('computes progress toward the next tier', () => {
    const b = tierBadge(12_500);
    expect(b.tier).toBe('bronze');
    expect(b.progressPct).toBe(50);
    expect(b.nextTier).toBe('silver');
  });

  it('gold tier has no next tier', () => {
    const g = tierBadge(999_999);
    expect(g.nextTier).toBeNull();
    expect(g.progressPct).toBe(100);
  });
});

describe('S2.4 — smart substitution card', () => {
  it('picks the best candidate deterministically', () => {
    const card = substitutionCard(
      { productId: 'orig', name: 'Amul Butter 500g', quantity: 1, unitPaisa: 575 },
      [
        { productId: 's1', name: 'Amul Butter 200g', unitPaisa: 260 },
        { productId: 's2', name: 'Nandini Butter 500g', unitPaisa: 540 },
        { productId: 's3', name: 'Bread 400g', unitPaisa: 45 },
      ],
    );
    // B.1 deterministic score supersedes the S2.4 pack-price heuristic:
    // same-brand pack now wins over a same-size other brand.
    expect(card.productId).toBe('s1');
    expect(card.priceDiffPaisa).toBe(-315);
    expect(card.reason).toBe('same product, cheaper');
  });

  it('rejects an empty candidate list', () => {
    expect(() => substitutionCard(
      { productId: 'orig', name: 'x', quantity: 1, unitPaisa: 100 },
      [],
    )).toThrow(/candidates/);
  });

  it('flags a price jump', () => {
    const card = substitutionCard(
      { productId: 'orig', name: 'Amul Butter 500g', quantity: 1, unitPaisa: 575 },
      [{ productId: 's1', name: 'Fancy Butter 500g', unitPaisa: 800 }],
    );
    expect(card.priceUpPaisa).toBeGreaterThan(0);
  });
});

describe('S2.5 — add after checkout', () => {
  const paidAt = '2026-08-14T10:00:00Z';

  it('visible within the 5-minute window', () => {
    expect(addAfterCheckoutVisible(paidAt, '2026-08-14T10:04:00Z')).toBe(true);
  });

  it('hidden after the window closes', () => {
    expect(addAfterCheckoutVisible(paidAt, '2026-08-14T10:06:00Z')).toBe(false);
  });

  it('hidden before payment', () => {
    expect(addAfterCheckoutVisible(paidAt, '2026-08-14T09:59:00Z')).toBe(false);
  });
});
