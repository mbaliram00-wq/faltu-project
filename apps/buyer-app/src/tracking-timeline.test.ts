import { describe, it, expect } from 'vitest';
import { trackingTimeline } from './tracking-timeline.js';
import { etaRangeLabel } from './eta-range.js';

describe('tracking timeline', () => {
  it('marks every step before the current status as done', () => {
    const t = trackingTimeline('OUT_FOR_DELIVERY', etaRangeLabel({ etaMin: 4, etaMax: 8 }));
    expect(t.steps.filter((s) => s.done).map((s) => s.id)).toEqual([
      'STORE_ACCEPTED',
      'PICKING',
      'PACKED',
    ]);
    expect(t.steps.find((s) => s.current)?.id).toBe('OUT_FOR_DELIVERY');
  });

  it('surfaces ETA inside the live-region status', () => {
    const t = trackingTimeline('PICKING', etaRangeLabel({ etaMin: 8, etaMax: 12 }));
    expect(t.statusText).toBe('Picker is shopping — ETA 8–12 min');
  });

  it('returns a delivered status with no ETA suffix', () => {
    const t = trackingTimeline('DELIVERED', '—');
    expect(t.statusText).toBe('Delivered');
    expect(t.steps.at(-1)?.current).toBe(true);
  });

  it('handles an unknown status (before STORE_ACCEPTED) without crashing', () => {
    const t = trackingTimeline('CREATED', '—');
    expect(t.currentIndex).toBe(-1);
    expect(t.statusText).toBe('Awaiting store confirmation');
  });
});
