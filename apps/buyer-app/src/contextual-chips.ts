/**
 * S2.1 — Hyper-contextual home row: time-of-day chips with weekend variants.
 * Pure; the consumer renders chips and routes on id.
 */

export interface ContextualChip {
  id: string;
  label: string;
}

function slot(hour: number): 'breakfast' | 'lunch' | 'snacks' {
  if (hour < 11) return 'breakfast';
  if (hour < 17) return 'lunch';
  return 'snacks';
}

export function contextualChips(hour: number, weekday: number): ContextualChip[] {
  const s = slot(hour);
  const weekend = weekday === 0 || weekday === 6;
  const labels: Record<string, string> = {
    breakfast: weekend ? 'Family breakfast' : 'Breakfast',
    lunch: weekend ? 'Family lunch' : 'Lunch',
    snacks: weekend ? 'Weekend snacks' : 'Evening snacks',
  };
  return [{ id: s, label: labels[s]! }];
}
