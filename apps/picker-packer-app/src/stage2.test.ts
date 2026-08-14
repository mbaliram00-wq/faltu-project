import { describe, it, expect } from 'vitest';
import { leaderboardStanding } from './leaderboard.js';

describe('S2.9 — picker performance leaderboard', () => {
  const rows = [
    { pickerId: 'p1', itemsPicked: 120, itemsPerMin: 4.0 },
    { pickerId: 'p2', itemsPicked: 90, itemsPerMin: 3.2 },
    { pickerId: 'p3', itemsPicked: 90, itemsPerMin: 5.0 },
    { pickerId: 'p4', itemsPicked: 40, itemsPerMin: 2.0 },
  ];

  it('ranks by items picked', () => {
    expect(leaderboardStanding(rows, 'p1').rank).toBe(1);
    expect(leaderboardStanding(rows, 'p4').rank).toBe(4);
  });

  it('breaks ties by pick speed', () => {
    const s = leaderboardStanding(rows, 'p2');
    expect(s.rank).toBe(3);
  });

  it('exposes percentile for motivational copy', () => {
    expect(leaderboardStanding(rows, 'p1').percentile).toBe(100);
    expect(leaderboardStanding(rows, 'p4').percentile).toBe(25);
  });

  it('rejects an unknown picker', () => {
    expect(() => leaderboardStanding(rows, 'nobody')).toThrow(/pickerId/);
  });
});
