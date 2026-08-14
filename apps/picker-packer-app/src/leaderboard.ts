/**
 * S2.9 — Picker performance leaderboard: per-shift standings.
 */

export interface PickerRow {
  pickerId: string;
  itemsPicked: number;
  itemsPerMin: number;
}

export interface Standing {
  pickerId: string;
  rank: number;
  percentile: number;
}

export function leaderboardStanding(rows: PickerRow[], pickerId: string): Standing {
  const sorted = [...rows].sort(
    (a, b) => b.itemsPicked - a.itemsPicked || b.itemsPerMin - a.itemsPerMin,
  );
  const idx = sorted.findIndex((r) => r.pickerId === pickerId);
  if (idx < 0) throw new Error(`pickerId not on the board: ${pickerId}`);
  const rank = idx + 1;
  const percentile = Math.round(((rows.length - idx) / rows.length) * 100);
  return { pickerId, rank, percentile };
}
