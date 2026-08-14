/**
 * S2.2 — Order challenge card (campaign → card payload).
 */

export interface ChallengeCampaign {
  id: string;
  title: string;
  goal: number;
  completed: number;
  rewardPaisa: number;
  endsAt: string;
  now: string;
}

export interface ChallengeCard {
  title: string;
  progressPct: number;
  rewardText: string;
  expiresInDays: number;
  cta: string;
}

export function paisaToRupees(paisa: number): string {
  return `₹${(paisa / 100).toFixed(paisa % 100 === 0 ? 0 : 2)}`;
}

export function challengeCard(c: ChallengeCampaign): ChallengeCard {
  if (c.goal <= 0) throw new Error(`challenge goal must be positive: ${c.goal}`);
  const progressPct = Math.min(100, Math.round((c.completed / c.goal) * 100));
  const expiresInDays = Math.max(
    0,
    Math.floor((new Date(c.endsAt).getTime() - new Date(c.now).getTime()) / 86_400_000) || 0,
  );
  return {
    title: c.title,
    progressPct,
    rewardText: `${paisaToRupees(c.rewardPaisa)} off`,
    expiresInDays,
    cta: progressPct >= 100 ? 'Claim' : 'Continue',
  };
}
