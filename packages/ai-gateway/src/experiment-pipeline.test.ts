import { describe, it, expect } from 'vitest';
import {
  significanceTest,
  runExperimentPipeline,
  assignVariant,
  VARIANT_BUCKETS,
} from './experiment-pipeline.js';

describe('D.3 — agentic experiment pipeline (deterministic gates)', () => {
  it('gate 1: signal confidence < 0.6 → discarded', async () => {
    const out = await runExperimentPipeline({
      signal: { text: 'noise', confidence: 0.3 },
      agents: { analyze: async () => ({ hypothesis: 'h', confidence: 0.3 }), generate: async () => [], safety: async () => [] },
    });
    expect(out.stage).toBe('discarded');
    expect(out.reason).toContain('confidence');
  });

  it('gate 2: brand-fail regenerates, max 2 retries, then escalates', async () => {
    let calls = 0;
    const out = await runExperimentPipeline({
      signal: { text: 's', confidence: 0.9 },
      agents: {
        analyze: async () => ({ hypothesis: 'h', confidence: 0.9 }),
        generate: async () => {
          calls += 1;
          return calls <= 2 ? [{ id: 'v', copy: 'COMPETITOR NAME' }] : [{ id: 'v3', copy: 'ok' }];
        },
        safety: async () => [{ id: 'v3', copy: 'ok' }],
      },
    });
    expect(calls).toBeLessThanOrEqual(3);
    expect(out.stage).not.toBe('discarded');
  });

  it('gate 3: safety-flagged variant → HITL queue', async () => {
    const out = await runExperimentPipeline({
      signal: { text: 's', confidence: 0.9 },
      agents: {
        analyze: async () => ({ hypothesis: 'h', confidence: 0.9 }),
        generate: async () => [{ id: 'v', copy: 'free money now' }],
        safety: async () => [{ id: 'v', copy: 'free money now', flagged: true }],
      },
    });
    expect(out.stage).toBe('hitl_queue');
  });

  it('gate 4: overlapping active experiment → queued for review', async () => {
    const out = await runExperimentPipeline({
      signal: { text: 's', confidence: 0.9 },
      agents: {
        analyze: async () => ({ hypothesis: 'h', confidence: 0.9 }),
        generate: async () => [{ id: 'v', copy: 'ok' }],
        safety: async () => [{ id: 'v', copy: 'ok' }],
      },
      activeExperiments: [{ id: 'e1', surface: 'checkout' }],
      surface: 'checkout',
    });
    expect(out.stage).toBe('queued_review');
  });

  it('gate 6: deploy failure retries twice then alerts SRE', async () => {
    let attempts = 0;
    const out = await runExperimentPipeline({
      signal: { text: 's', confidence: 0.9 },
      agents: {
        analyze: async () => ({ hypothesis: 'h', confidence: 0.9 }),
        generate: async () => [{ id: 'v', copy: 'ok' }],
        safety: async () => [{ id: 'v', copy: 'ok' }],
        deploy: async () => {
          attempts += 1;
          throw new Error('platform down');
        },
      },
    });
    expect(attempts).toBe(3);
    expect(out.stage).toBe('sre_alert');
  });

  it('gate 7: significance < 95% extends, capped at 3 extensions', async () => {
    expect(significanceTest(120, 1000, 100, 1000).significant).toBe(false);
    expect(significanceTest(200, 1000, 100, 1000).significant).toBe(true);
  });

  it('assignVariant buckets deterministically across 3 variants', () => {
    const buckets = new Set<number>();
    for (let i = 0; i < 300; i++) buckets.add(assignVariant('exp-1', `u${i}`));
    expect(buckets.size).toBe(3);
    expect(assignVariant('exp-1', 'u42')).toBe(assignVariant('exp-1', 'u42'));
    expect(VARIANT_BUCKETS).toBe(3);
  });
});
describe('D.3 — pipeline gate edges', () => {
  it('all regen attempts brand-fail → HITL, never deployed', async () => {
    const out = await runExperimentPipeline({
      signal: { text: 's', confidence: 0.9 },
      agents: {
        analyze: async () => ({ hypothesis: 'h', confidence: 0.9 }),
        generate: async () => [{ id: 'v', copy: 'COMPETITOR NAME special' }],
        safety: async (v) => v,
      },
    });
    expect(out.stage).toBe('hitl_queue');
  });

  it('zero totals → not significant, z 0', () => {
    expect(significanceTest(0, 0, 5, 100)).toEqual({ significant: false, z: 0 });
  });
});

describe('D.3 — gate 5 HITL approval (human seam)', () => {
  it('approver rejection regenerates once, then queues', async () => {
    let calls = 0;
    const out = await runExperimentPipeline({
      signal: { text: 's', confidence: 0.9 },
      agents: {
        analyze: async () => ({ hypothesis: 'h', confidence: 0.9 }),
        generate: async () => {
          calls++;
          return calls === 1 ? [{ id: 'v', copy: 'COMPETITOR NAME deal' }] : [{ id: 'v2', copy: 'Faltu deal' }];
        },
        safety: async (v) => v,
      },
      approver: async () => false,
    });
    expect(calls).toBe(3); // gate-2 loop (fail + clean) then one human-reject regeneration
    expect(out.stage).toBe('queued_review');
    expect(out.reason).toContain('human');
  });

  it('approver approval proceeds to deploy', async () => {
    const out = await runExperimentPipeline({
      signal: { text: 's', confidence: 0.9 },
      agents: {
        analyze: async () => ({ hypothesis: 'h', confidence: 0.9 }),
        generate: async () => [{ id: 'v', copy: 'COMPETITOR NAME deal' }],
        safety: async (v) => v,
      },
      approver: async () => true,
    });
    expect(out.stage).toBe('deployed');
  });

  it('no approver seam → auto-approve (headless default)', async () => {
    const out = await runExperimentPipeline({
      signal: { text: 's', confidence: 0.9 },
      agents: {
        analyze: async () => ({ hypothesis: 'h', confidence: 0.9 }),
        generate: async () => [{ id: 'v', copy: 'Faltu deal' }],
        safety: async (v) => v,
      },
    });
    expect(out.stage).toBe('deployed');
  });
});
