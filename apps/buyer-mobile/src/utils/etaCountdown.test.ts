import { describe, it, expect } from 'vitest';
import { anchorCountdown, remainingSeconds, formatCountdown } from './etaCountdown';

describe('anchorCountdown', () => {
  it('anchors at now + eta on first sight', () => {
    const a = anchorCountdown(null, 'IN_TRANSIT:6', 6, 1_000_000);
    expect(a.targetMs).toBe(1_000_000 + 6 * 60_000);
  });

  it('keeps the same anchor across polls while status and eta hold', () => {
    const a = anchorCountdown(null, 'IN_TRANSIT:6', 6, 1_000_000);
    const b = anchorCountdown(a, 'IN_TRANSIT:6', 6, 1_020_000);
    expect(b).toBe(a); // identity — no snap-back every poll
  });

  it('re-anchors when the status changes', () => {
    const a = anchorCountdown(null, 'IN_TRANSIT:6', 6, 0);
    const b = anchorCountdown(a, 'PICKED_UP:8', 8, 60_000);
    expect(b.targetMs).toBe(60_000 + 8 * 60_000);
  });

  it('re-anchors when the estimate changes', () => {
    const a = anchorCountdown(null, 'PICKING:12', 12, 0);
    const b = anchorCountdown(a, 'PICKING:10', 10, 30_000);
    expect(b.targetMs).toBe(30_000 + 10 * 60_000);
  });
});

describe('remainingSeconds', () => {
  it('counts down and clamps at zero', () => {
    expect(remainingSeconds(60_000, 0)).toBe(60);
    expect(remainingSeconds(60_000, 30_500)).toBe(30); // ceil, mid-second
    expect(remainingSeconds(60_000, 60_001)).toBe(0);
    expect(remainingSeconds(60_000, 999_999)).toBe(0);
  });
});

describe('formatCountdown', () => {
  it('renders m:ss', () => {
    expect(formatCountdown(587)).toBe('9:47');
    expect(formatCountdown(5)).toBe('0:05');
    expect(formatCountdown(600)).toBe('10:00');
    expect(formatCountdown(-3)).toBe('0:00');
  });
});
