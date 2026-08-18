import { describe, it, expect } from 'vitest';
import { evaluateExperiment, MAX_EXTENSIONS } from './experiment-pipeline.js';

describe('D.3 — stage 7 monitoring: winner or extend', () => {
  it('significant lift → winner declared', () => {
    const out = evaluateExperiment({
      control: { conversions: 100, total: 1000 },
      variant: { conversions: 200, total: 1000 },
      extensionsUsed: 0,
    });
    expect(out.winner).toBe('variant');
    expect(out.extend).toBe(false);
  });

  it('no lift → extension, capped at 3', () => {
    const out = evaluateExperiment({
      control: { conversions: 120, total: 1000 },
      variant: { conversions: 100, total: 1000 },
      extensionsUsed: 2,
    });
    expect(out.extend).toBe(true);
    expect(out.extensionsLeft).toBe(1);
    const exhausted = evaluateExperiment({
      control: { conversions: 120, total: 1000 },
      variant: { conversions: 100, total: 1000 },
      extensionsUsed: 3,
    });
    expect(exhausted.extend).toBe(false);
    expect(exhausted.winner).toBe('control');
  });

  it('variant worse but significant → control wins', () => {
    const out = evaluateExperiment({
      control: { conversions: 200, total: 1000 },
      variant: { conversions: 100, total: 1000 },
      extensionsUsed: 0,
    });
    expect(out.winner).toBe('control');
  });
});