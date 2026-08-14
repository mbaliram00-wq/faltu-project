/**
 * S2.3 — Streak bar & tiered loyalty badge. Spend in paisa since membership
 * start; tiers are thresholds, progress toward next tier is linear.
 */

export interface StreakBar {
  days: number;
  label: string;
  nextMilestone: number;
  bonusLabel: string;
}

const MILESTONE = 5;

export function streakBar(days: number): StreakBar {
  if (days < 0) throw new Error(`streak days cannot be negative: ${days}`);
  const nextMilestone = Math.ceil((days + 1) / MILESTONE) * MILESTONE;
  const toMilestone = MILESTONE - (days % MILESTONE);
  const bonusLabel =
    toMilestone === 1
      ? `Order tomorrow for the ${nextMilestone}-day bonus`
      : `Order in ${toMilestone} days for the ${nextMilestone}-day bonus`;
  return {
    days,
    label: `${days}-day streak`,
    nextMilestone,
    bonusLabel,
  };
}

export type Tier = 'bronze' | 'silver' | 'gold';

export interface TierBadge {
  tier: Tier;
  nextTier: Tier | null;
  progressPct: number;
}

export const TIER_MIN_PAISA: Record<Tier, number> = { bronze: 0, silver: 25_000, gold: 100_000 };

export function tierBadge(spendPaisa: number): TierBadge {
  if (spendPaisa < 0) throw new Error(`spend cannot be negative: ${spendPaisa}`);
  const order: Tier[] = ['bronze', 'silver', 'gold'];
  let tier: Tier = 'bronze';
  for (const t of order) if (spendPaisa >= TIER_MIN_PAISA[t]) tier = t;
  const idx = order.indexOf(tier);
  const nextTier = idx < order.length - 1 ? order[idx + 1]! : null;
  if (!nextTier) return { tier, nextTier: null, progressPct: 100 };
  const floor = TIER_MIN_PAISA[tier];
  const ceil = TIER_MIN_PAISA[nextTier];
  const progressPct = Math.min(100, Math.round(((spendPaisa - floor) / (ceil - floor)) * 100));
  return { tier, nextTier, progressPct };
}
