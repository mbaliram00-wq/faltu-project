import { describe, it, expect, vi } from 'vitest';
import {
  zScoreAnomaly,
  sampleSizePerArm,
  bucket,
  chiSquarePValue,
  srmCheck,
  cupedAdjust,
  zTestPValue,
  sprtUpdate,
  decide,
  ExperimentationPipeline,
} from './index.js';

describe('signal detection', () => {
  it('flags z≥3 anomaly on last point', () => {
    expect(zScoreAnomaly([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 10]).anomaly).toBe(true);
    expect(zScoreAnomaly([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]).anomaly).toBe(false);
    expect(zScoreAnomaly([1, 2, 3]).anomaly).toBe(false); // too little history
  });
});

describe('design', () => {
  it('sample size grows with smaller MDE', () => {
    const small = sampleSizePerArm({ baseline: 100, mdePct: 10 });
    const big = sampleSizePerArm({ baseline: 100, mdePct: 5 });
    expect(big).toBeGreaterThan(small);
    expect(small).toBeGreaterThan(0);
  });

  it('bucketing is deterministic and balanced', () => {
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 1000; i++) counts[bucket(`u${i}`, 'exp1', 4)]! += 1;
    const avg = 250;
    for (const c of counts) expect(Math.abs(c - avg)).toBeLessThan(50);
    expect(bucket('u1', 'exp1', 4)).toBe(bucket('u1', 'exp1', 4));
  });
});

describe('integrity (SRM)', () => {
  it('balanced split passes', () => {
    const r = srmCheck([100, 100], [100, 100]);
    expect(r.mismatch).toBe(false);
    expect(r.p).toBe(1);
  });

  it('severe imbalance p<0.01 → mismatch (auto-pause)', () => {
    const r = srmCheck([900, 100], [500, 500]);
    expect(r.mismatch).toBe(true);
    expect(r.p).toBeLessThan(0.01);
  });

  it('chi-square p-value sanity', () => {
    expect(chiSquarePValue(0)).toBe(1);
    expect(chiSquarePValue(100)).toBeLessThan(0.001);
  });
});

describe('results (CUPED + z-test)', () => {
  it('CUPED adjusts means and reports variance reduction', () => {
    const y = [10, 11, 12, 10.5, 11.5];
    const x = [1, 2, 3, 2, 2.5]; // correlated covariate
    const y2 = [12, 13, 14, 12.5, 13.5];
    const x2 = [2, 3, 4, 3, 3.5];
    const r = cupedAdjust(y, x, y2, x2);
    // raw diff is 2; CUPED shrinks it by the covariate explanation
    expect(Math.abs(r.meanB - r.meanA)).toBeGreaterThan(0.5);
    expect(Math.abs(r.meanB - r.meanA)).toBeLessThan(2);
    expect(r.varianceReductionPct).toBeGreaterThan(0);
  });

  it('z-test p-value: big difference → significant', () => {
    const p = zTestPValue(110, 10, 1000, 100, 10, 1000);
    expect(p).toBeLessThan(0.05);
    const p0 = zTestPValue(100, 10, 1000, 100, 10, 1000);
    expect(p0).toBeGreaterThan(0.9);
  });
});

describe('early stopping (SPRT)', () => {
  it('strong effect rejects H0 quickly', () => {
    let s: { llr: number; decision: 'continue' | 'accept-h0' | 'reject-h0' } = { llr: 0, decision: 'continue' };
    for (let i = 0; i < 30; i++) {
      s = sprtUpdate(s, 5, 1, 6); // true mean above μ0+δ
    }
    expect(s.decision).toBe('reject-h0');
  });

  it('no effect accepts H0', () => {
    let s: { llr: number; decision: 'continue' | 'accept-h0' | 'reject-h0' } = { llr: 0, decision: 'continue' };
    for (let i = 0; i < 30; i++) {
      s = sprtUpdate(s, 5, 1, 0.5); // observations ~0, far below δ
    }
    expect(s.decision).toBe('accept-h0');
  });
});

describe('decision', () => {
  it('promotes only with p<α AND margin>5%', () => {
    expect(decide(0.01, 8)).toMatchObject({ action: 'promote' });
    expect(decide(0.10, 8).action).toBe('hold');
    expect(decide(0.01, 3).action).toBe('hold');
  });
});

describe('pipeline', () => {
  it('no signal → hold', async () => {
    const pipe = new ExperimentationPipeline({ getSeries: async () => Array.from({ length: 20 }, () => 5) });
    const r = await pipe.run({ metric: 'aov', baseline: 550, variant: 'gourmet-banner' });
    expect(r.decision.reasons).toContain('no signal');
  });

  it('signal → hypothesis → design → content deploy seam', async () => {
    const deploy = vi.fn(async () => {});
    const series = Array.from({ length: 20 }, () => 5);
    series.push(30);
    const pipe = new ExperimentationPipeline({
      getSeries: async () => series,
      generateHypothesis: async () => ({
        signal: { metric: 'aov', z: 10 },
        metric: 'aov',
        variant: 'gourmet-banner',
        expectedLiftPct: 15,
        generatedBy: 'llm' as const,
      }),
      deployContent: deploy,
    });
    const r = await pipe.run({ metric: 'aov', baseline: 550, variant: 'gourmet-banner' });
    expect(r.hypothesis.generatedBy).toBe('llm');
    expect(r.hypothesis.expectedLiftPct).toBe(15);
    expect(deploy).toHaveBeenCalledTimes(1);
  });
});
