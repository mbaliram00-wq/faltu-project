import { describe, it, expect } from 'vitest';
import { ttsTurnPhrase, turnInstruction } from './tts-nav.js';
import { surgeLevel, surgeHeatCells } from './surge-heat.js';
import { suggestionFor } from './break-suggest.js';
import { earningsBreakdown } from './earnings-breakdown.js';
import { nearHomeBanner } from './near-home.js';
import { fatigueWarning } from './fatigue.js';
import { isFall, crashCountdown, CRASH_COUNTDOWN_S, FALL_G_FORCE } from './crash-safety.js';

describe('S2.10 — voice-first TTS navigation', () => {
  it('turns an instruction into a spoken phrase', () => {
    expect(ttsTurnPhrase('Turn left in 200 meters')).toBe('In 200 meters, turn left.');
  });

  it('formats short distances in the TTS phrase', () => {
    expect(ttsTurnPhrase('Turn right in 50 meters')).toBe('In 50 meters, turn right.');
  });

  it('strips units from the raw instruction before speaking', () => {
    const p = ttsTurnPhrase('Continue straight for 1.2 km');
    expect(p).toContain('1.2 km');
    expect(p).not.toContain('meters');
  });

  it('extracts a turn type for icon rendering', () => {
    expect(turnInstruction('Turn left in 200 meters').turn).toBe('left');
    expect(turnInstruction('Turn right in 200 meters').turn).toBe('right');
    expect(turnInstruction('Continue straight for 1.2 km').turn).toBe('straight');
  });
});

describe('S2.11 — surge heatmap on earnings', () => {
  it('maps multiplier to heat levels', () => {
    expect(surgeLevel(1.0)).toBe(0);
    expect(surgeLevel(1.3)).toBe(1);
    expect(surgeLevel(1.7)).toBe(2);
    expect(surgeLevel(2.2)).toBe(3);
  });

  it('builds heat cells per zone', () => {
    const cells = surgeHeatCells([
      { zoneId: 'z1', multiplier: 1.0 },
      { zoneId: 'z2', multiplier: 1.8 },
    ]);
    expect(cells.find((c) => c.zoneId === 'z2')?.level).toBe(2);
    expect(cells.find((c) => c.zoneId === 'z1')?.level).toBe(0);
  });
});

describe('S2.12 — fuel/break suggestions', () => {
  it('suggests fuel below a fuel threshold', () => {
    expect(suggestionFor({ onlineHours: 2, fuelLevelPct: 15 })!.type).toBe('fuel');
  });

  it('suggests a break after long shifts', () => {
    expect(suggestionFor({ onlineHours: 6, fuelLevelPct: 80 })!.type).toBe('break');
  });

  it('suggests nothing when all is fine', () => {
    expect(suggestionFor({ onlineHours: 2, fuelLevelPct: 80 })).toBeNull();
  });
});

describe('S2.14 — earnings transparency breakdown', () => {
  it('splits earnings into labeled segments', () => {
    const segs = earningsBreakdown({ deliveryPaisa: 4000, tipPaisa: 500, surgePaisa: 600, platformFeePaisa: 200 });
    expect(segs.map((s) => s.label)).toEqual(['delivery', 'tip', 'surge', 'platform fee']);
    expect(segs.reduce((a, s) => a + s.paisa, 0)).toBe(5300);
  });

  it('computes percentages that sum to 100', () => {
    const segs = earningsBreakdown({ deliveryPaisa: 4000, tipPaisa: 500, surgePaisa: 600, platformFeePaisa: 200 });
    expect(segs.reduce((a, s) => a + s.pct, 0)).toBe(100);
  });

  it('handles a zero-total gracefully', () => {
    const segs = earningsBreakdown({ deliveryPaisa: 0, tipPaisa: 0, surgePaisa: 0, platformFeePaisa: 0 });
    expect(segs.every((s) => s.pct === 0)).toBe(true);
  });
});

describe('S2.15 — last order near home', () => {
  it('suggests heading home when the last drop-off is close', () => {
    const b = nearHomeBanner({ x: 1, y: 1 }, { x: 1.02, y: 1.01 }, 0.5);
    expect(b?.suggested).toBe(true);
  });

  it('stays quiet when the last drop-off is far from home', () => {
    const b = nearHomeBanner({ x: 5, y: 5 }, { x: 1, y: 1 }, 0.5);
    expect(b).toBeNull();
  });
});

describe('S2.16 — fatigue management', () => {
  it('warns after 10 online hours', () => {
    expect(fatigueWarning(10.5).warn).toBe(true);
  });

  it('does not warn under 10 hours', () => {
    expect(fatigueWarning(8).warn).toBe(false);
  });
});

describe('S2.13 — crash detection + auto-emergency countdown', () => {
  const G = 9.80665;
  it('flags a fall from accelerometer magnitude spike (m/s²)', () => {
    expect(isFall(0, 0, 4 * G)).toBe(true);
    expect(isFall(0, 0, 1 * G)).toBe(false);
  });

  it('accepts exactly the threshold as a fall', () => {
    expect(isFall(FALL_G_FORCE * G, 0, 0)).toBe(true);
  });

  it('gives the full countdown right after the fall', () => {
    const s = crashCountdown(1_000_000, 1_000_000);
    expect(s.secondsLeft).toBe(CRASH_COUNTDOWN_S);
    expect(s.acknowledged).toBe(false);
    expect(s.escalated).toBe(false);
  });

  it('counts down to zero and escalates at 15s without acknowledgement', () => {
    const s = crashCountdown(1_000_000 + CRASH_COUNTDOWN_S * 1000, 1_000_000);
    expect(s.secondsLeft).toBe(0);
    expect(s.escalated).toBe(true);
  });

  it('never escalates after an in-window acknowledgement', () => {
    const s = crashCountdown(1_000_000 + 60_000, 1_000_000, 1_000_000 + 3_000);
    expect(s.acknowledged).toBe(true);
    expect(s.escalated).toBe(false);
    expect(s.secondsLeft).toBe(0);
  });

  it('a late acknowledgement does not erase an escalation that already fired', () => {
    const s = crashCountdown(1_000_000 + 60_000, 1_000_000, 1_000_000 + 20_000);
    expect(s.escalated).toBe(true);
    expect(s.acknowledged).toBe(false);
  });

  it('clamps the countdown for skewed clocks (now before fallAt)', () => {
    const s = crashCountdown(1_000_000 - 5_000, 1_000_000);
    expect(s.secondsLeft).toBe(CRASH_COUNTDOWN_S);
    expect(s.escalated).toBe(false);
  });
});
