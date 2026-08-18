/** D.3 — agentic experimentation pipeline (hand-rolled): sequential stages
 *  with deterministic gates between injected LLM agents. The gates are real;
 *  the agents are seams. Eval framework: significance z-test (95%), variant
 *  bucketing, HITL gates. */

export const VARIANT_BUCKETS = 3;
export const MIN_CONFIDENCE = 0.6;
export const MAX_REGEN = 2; // attempts after the first generation
export const MAX_DEPLOY_RETRIES = 2; // attempts after the first deploy try
export const SIGNIFICANCE_Z = 1.96; // 95% two-tailed

export type PipelineStage =
  | 'discarded'
  | 'hitl_queue'
  | 'queued_review'
  | 'deployed'
  | 'sre_alert';

export interface Signal {
  text: string;
  confidence: number;
}

export interface Hypothesis {
  hypothesis: string;
  confidence: number;
}

export interface Variant {
  id: string;
  copy: string;
  flagged?: boolean;
}

export interface PipelineAgents {
  analyze: (signal: Signal) => Promise<Hypothesis>;
  generate: (hypothesis: Hypothesis) => Promise<Variant[]>;
  safety: (variants: Variant[]) => Promise<Variant[]>;
  deploy?: (variants: Variant[]) => Promise<void>;
}

export interface PipelineInput {
  signal: Signal;
  agents: PipelineAgents;
  activeExperiments?: { id: string; surface: string }[];
  surface?: string;
  /** gate 5: human approval seam. Absent → headless auto-approve.
   *  Rejection feeds back to Agent 2 (one regeneration), then queues. */
  approver?: (variants: Variant[], reason: string) => Promise<boolean>;
}

export interface PipelineOutput {
  stage: PipelineStage;
  reason?: string;
  variants?: Variant[];
}

export function assignVariant(experimentId: string, userId: string): number {
  let hash = 0;
  for (const c of `${experimentId}:${userId}`) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return hash % VARIANT_BUCKETS;
}

/** two-proportion z-test for 95% significance */
export function significanceTest(
  controlConv: number,
  controlTotal: number,
  variantConv: number,
  variantTotal: number,
): { significant: boolean; z: number } {
  if (controlTotal <= 0 || variantTotal <= 0) return { significant: false, z: 0 };
  const p1 = controlConv / controlTotal;
  const p2 = variantConv / variantTotal;
  const p = (controlConv + variantConv) / (controlTotal + variantTotal);
  const se = Math.sqrt(p * (1 - p) * (1 / controlTotal + 1 / variantTotal));
  const z = se === 0 ? 0 : Math.abs(p1 - p2) / se;
  return { significant: z > SIGNIFICANCE_Z, z };
}

const BRAND_FAIL = /competitor|zepto|blinkit|instamart|dunzo|bigbasket/i;

export async function runExperimentPipeline(input: PipelineInput): Promise<PipelineOutput> {
  const { signal, agents, activeExperiments = [], surface, approver } = input;

  // Agent 1 + gate 1
  const hypothesis = await agents.analyze(signal);
  if (hypothesis.confidence < MIN_CONFIDENCE) {
    return { stage: 'discarded', reason: 'signal confidence below 0.6' };
  }

  // Agent 2 + gate 2 (brand check, regenerate up to MAX_REGEN extra)
  let variants: Variant[] = [];
  for (let attempt = 0; attempt <= MAX_REGEN; attempt++) {
    variants = await agents.generate(hypothesis);
    if (variants.every((v) => !BRAND_FAIL.test(v.copy))) break;
  }

  // Agent 5 (HITL) — consulted only when a human seam exists; absent, the
  // gates below keep their headless defaults (brand/safety → queue, no auto-ship).
  const gate5 = async (vs: Variant[], reason: string): Promise<Variant[] | 'rejected'> => {
    if (!approver) return vs;
    if (await approver(vs, reason)) return vs;
    const regen = await agents.generate(hypothesis); // feedback loop to Agent 2
    if (await approver(regen, `${reason} (regenerated)`)) return regen;
    return 'rejected';
  };

  // human-approved (or regenerated) content proceeds; no human seam → auto-queue
  const headlessOrApproved = (r: Variant[] | 'rejected'): r is Variant[] => r !== 'rejected';

  if (variants.some((v) => BRAND_FAIL.test(v.copy))) {
    const r = await gate5(variants, 'brand check failed');
    if (r === 'rejected') return { stage: 'queued_review', reason: 'rejected by human after regeneration', variants };
    if (!approver) return { stage: 'hitl_queue', reason: 'brand check failed after regeneration', variants };
    variants = r; // human overrode the brand check
  }

  // Agent 3 + gate 3
  let screened = await agents.safety(variants);
  if (screened.some((v) => v.flagged)) {
    const r = await gate5(screened, 'safety flag');
    if (r === 'rejected') return { stage: 'queued_review', reason: 'rejected by human after safety flag', variants: screened };
    if (!approver) return { stage: 'hitl_queue', reason: 'safety filter flagged a variant', variants: screened };
    if (headlessOrApproved(r)) screened = r;
  }

  // Agent 4 (deterministic stat gate) + gate 4
  if (surface && activeExperiments.some((e) => e.surface === surface)) {
    const r = await gate5(screened, 'overlaps an active experiment');
    if (r === 'rejected') return { stage: 'queued_review', reason: 'rejected by human after overlap review', variants: screened };
    if (!approver) return { stage: 'queued_review', reason: 'overlaps an active experiment', variants: screened };
    if (headlessOrApproved(r)) screened = r;
  }

  // Agent 5 on the success path (human reviews content/safety/stat before deploy)
  const final = await gate5(screened, 'final review');
  if (final === 'rejected') return { stage: 'queued_review', reason: 'rejected by human at final review', variants: screened };
  screened = final;

  // Agent 6 (deterministic deploy) + gate 6
  if (agents.deploy) {
    let deployed = false;
    for (let attempt = 0; attempt <= MAX_DEPLOY_RETRIES; attempt++) {
      try {
        await agents.deploy(screened);
        deployed = true;
        break;
      } catch {
        /* retry */
      }
    }
    if (!deployed) return { stage: 'sre_alert', reason: 'deploy failed after retries', variants: screened };
  }

  return { stage: 'deployed', variants: screened };
}
/** D.3 — stage 7 monitoring decision: significant → winner; otherwise extend
 *  (max 3 extensions), then default to control. */
export const MAX_EXTENSIONS = 3;

export interface MonitorInput {
  control: { conversions: number; total: number };
  variant: { conversions: number; total: number };
  extensionsUsed: number;
}

export interface MonitorOutput {
  winner: 'control' | 'variant' | null;
  extend: boolean;
  extensionsLeft: number;
  z: number;
}

export function evaluateExperiment(input: MonitorInput): MonitorOutput {
  const res = significanceTest(input.control.conversions, input.control.total, input.variant.conversions, input.variant.total);
  if (res.significant) {
    return {
      winner: input.variant.conversions > input.control.conversions ? 'variant' : 'control',
      extend: false,
      extensionsLeft: 0,
      z: res.z,
    };
  }
  if (input.extensionsUsed >= MAX_EXTENSIONS) {
    return { winner: 'control', extend: false, extensionsLeft: 0, z: res.z };
  }
  return { winner: null, extend: true, extensionsLeft: MAX_EXTENSIONS - input.extensionsUsed, z: res.z };
}
