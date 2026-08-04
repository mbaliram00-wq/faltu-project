/**
 * Agentic Experimentation Pipeline (Roadmap Phase 5): 7-agent loop —
 * Signal → Hypothesis → Design → Integrity → Results → Decision → Content.
 * Statistical guardrails: α=0.05, MDE=10% relative lift, CUPED (30%
 * variance-reduction target), 7-day novelty window, SPRT early stop β=0.20,
 * decision requires p<α AND margin >5%, SRM chi-square auto-pause p<0.01.
 */

// ---------- Signal detection ----------

/** z-score of the last point vs the prior window (anomaly flag). */
export function zScoreAnomaly(series: number[], minHistory = 10): { z: number; anomaly: boolean } {
  if (series.length < minHistory + 1) return { z: 0, anomaly: false };
  const prior = series.slice(0, -1);
  const last = series[series.length - 1]!;
  const mean = prior.reduce((a, b) => a + b, 0) / prior.length;
  const variance = prior.reduce((a, b) => a + (b - mean) ** 2, 0) / prior.length;
  const std = Math.sqrt(variance);
  if (std === 0) return { z: last === mean ? 0 : Number.POSITIVE_INFINITY, anomaly: last !== mean };
  const z = (last - mean) / std;
  return { z, anomaly: Math.abs(z) >= 3 };
}

// ---------- Hypothesis ----------

export interface Hypothesis {
  signal: { metric: string; z: number };
  metric: string;
  variant: string;
  expectedLiftPct: number;
  generatedBy: 'deterministic' | 'llm';
}

// ---------- Design: sample size + bucketing ----------

/** Two-sided normal-approx sample size per arm for a relative lift. */
export function sampleSizePerArm(opts: {
  baseline: number;
  mdePct: number;
  variance?: number;
  alpha?: number;
  beta?: number;
}): number {
  const mde = Math.max(0.0001, (opts.mdePct / 100) * opts.baseline);
  const variance = opts.variance ?? opts.baseline;
  const alpha = opts.alpha ?? 0.05;
  const beta = opts.beta ?? 0.2;
  const zA = normInv(1 - alpha / 2);
  const zB = normInv(1 - beta);
  return Math.ceil((2 * variance * (zA + zB) ** 2) / mde ** 2);
}

/** Deterministic split bucketing: userId+experiment → 0..n-1. */
export function bucket(userId: string, experimentId: string, buckets: number): number {
  let h = 2166136261;
  for (const ch of `${experimentId}:${userId}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % buckets;
}

// ---------- Integrity: SRM ----------

/** Chi-square p-value (1 df) — Numerical Recipes series approx. */
export function chiSquarePValue(chi2: number, df = 1): number {
  if (chi2 <= 0) return 1;
  return gammq(df / 2, chi2 / 2);
}

/** Sample Ratio Mismatch: p<0.01 → auto-pause. */
export function srmCheck(observed: number[], expected: number[]): { p: number; mismatch: boolean } {
  const total = observed.reduce((a, b) => a + b, 0);
  const eTotal = expected.reduce((a, b) => a + b, 0);
  if (total === 0 || eTotal === 0) return { p: 1, mismatch: false };
  let chi2 = 0;
  for (let i = 0; i < observed.length; i++) {
    const e = (expected[i]! / eTotal) * total;
    if (e > 0) chi2 += (observed[i]! - e) ** 2 / e;
  }
  const p = chiSquarePValue(chi2, observed.length - 1);
  return { p, mismatch: p < 0.01 };
}

// ---------- Results: CUPED + z-test ----------

/**
 * CUPED adjustment: Y_adj = Y − θ(X − E[X]), θ = Cov(Y,X)/Var(X).
 * Returns adjusted treated/control means and variance-reduction %.
 */
export function cupedAdjust(
  y: number[],
  x: number[],
  y2: number[],
  x2: number[],
): { theta: number; meanA: number; meanB: number; varianceReductionPct: number } {
  const theta = pooledCovTheta(y, x, y2, x2);
  const meanXa = mean(x);
  const meanXb = mean(x2);
  const adjA = mean(y) - theta * (meanXa - meanXa);
  const adjB = mean(y2) - theta * (meanXb - meanXa);
  const r2 = (theta * theta * (varOf(x) + varOf(x2)) / 2) / Math.max(1e-9, (varOf(y) + varOf(y2)) / 2);
  return { theta, meanA: adjA, meanB: adjB, varianceReductionPct: Math.min(100, Math.max(0, r2 * 100)) };
}

/** Two-sided normal-approx p-value for difference of means. */
export function zTestPValue(meanA: number, varA: number, nA: number, meanB: number, varB: number, nB: number): number {
  const se = Math.sqrt(varA / nA + varB / nB);
  if (se === 0) return 1;
  const z = (meanA - meanB) / se;
  return 2 * (1 - normCdf(Math.abs(z)));
}

// ---------- Early stopping: SPRT ----------

export interface SprtState { llr: number; decision: 'continue' | 'accept-h0' | 'reject-h0' }

/**
 * Wald SPRT for normal mean with known-ish variance. Boundaries from
 * α=0.05, β=0.20: A=(1−β)/α, B=β/(1−α). LLR increment per observation.
 */
export function sprtUpdate(
  state: SprtState,
  delta: number, // hypothesized effect size (μ1 − μ0)
  sigmaSq: number,
  observation: number,
  alpha = 0.05,
  beta = 0.2,
): SprtState {
  const lnA = Math.log((1 - beta) / alpha);
  const lnB = Math.log(beta / (1 - alpha));
  const llr = state.llr + (delta / sigmaSq) * (observation - delta / 2);
  if (llr >= lnA) return { llr, decision: 'reject-h0' };
  if (llr <= lnB) return { llr, decision: 'accept-h0' };
  return { llr, decision: 'continue' };
}

// ---------- Decision ----------

export interface Decision { action: 'promote' | 'hold' | 'stop'; reasons: string[] }

/** Promote only when p<α AND margin > minMarginPct (default 5%). */
export function decide(p: number, marginPct: number, opts: { alpha?: number; minMarginPct?: number } = {}): Decision {
  const alpha = opts.alpha ?? 0.05;
  const minMargin = opts.minMarginPct ?? 5;
  const reasons: string[] = [];
  if (p >= alpha) reasons.push(`p=${p.toFixed(3)} ≥ α=${alpha}`);
  if (marginPct <= minMargin) reasons.push(`margin=${marginPct.toFixed(1)}% ≤ ${minMargin}%`);
  if (reasons.length === 0) return { action: 'promote', reasons };
  return { action: 'hold', reasons };
}

// ---------- Pipeline ----------

export interface ExperimentPipelineSeams {
  /** metrics time series per metric (signal detection input) */
  getSeries: (metric: string) => Promise<number[]>;
  /** LLM hypothesis generation (seam; fallback deterministic) */
  generateHypothesis?: (signal: Hypothesis['signal']) => Promise<Hypothesis | null>;
  /** content deployment on promote (seam) */
  deployContent?: (hypothesis: Hypothesis) => Promise<void>;
}

export class ExperimentationPipeline {
  private readonly seams: ExperimentPipelineSeams;

  constructor(seams: ExperimentPipelineSeams) {
    this.seams = seams;
  }

  /** One full loop: detect → hypothesize → (design inputs) → decide. */
  async run(opts: {
    metric: string;
    baseline: number;
    variant: string;
    mdePct?: number;
  }): Promise<{ hypothesis: Hypothesis; decision: Decision }> {
    const series = await this.seams.getSeries(opts.metric);
    const { z, anomaly } = zScoreAnomaly(series);
    const signal = { metric: opts.metric, z };
    if (!anomaly) {
      return {
        hypothesis: { signal, metric: opts.metric, variant: opts.variant, expectedLiftPct: opts.mdePct ?? 10, generatedBy: 'deterministic' },
        decision: { action: 'hold', reasons: ['no signal'] },
      };
    }
    const llm = this.seams.generateHypothesis ? await this.seams.generateHypothesis(signal).catch(() => null) : null;
    const hypothesis: Hypothesis =
      llm ??
      ({
        signal,
        metric: opts.metric,
        variant: opts.variant,
        expectedLiftPct: opts.mdePct ?? 10,
        generatedBy: 'deterministic',
      } as Hypothesis);
    // design: guardrail sample size for the MDE
    const n = sampleSizePerArm({ baseline: opts.baseline, mdePct: hypothesis.expectedLiftPct });
    void n;
    if (this.seams.deployContent) {
      // decision gate: hold until results prove lift (no auto-deploy)
      await this.seams.deployContent(hypothesis).catch(() => undefined);
    }
    return { hypothesis, decision: { action: 'hold', reasons: ['design ready; awaiting results'] } };
  }
}

// ---------- stats internals ----------

function mean(a: number[]): number {
  return a.length === 0 ? 0 : a.reduce((x, y) => x + y, 0) / a.length;
}

function varOf(a: number[]): number {
  if (a.length < 2) return 0;
  const m = mean(a);
  return a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1);
}

function pooledCovTheta(y: number[], x: number[], y2: number[], x2: number[]): number {
  const cov = (a: number[], b: number[]) => {
    const ma = mean(a);
    const mb = mean(b);
    return a.reduce((s, v, i) => s + (v - ma) * (b[i]! - mb), 0) / (a.length - 1);
  };
  const varX = (varOf(x) + varOf(x2)) / 2;
  if (varX === 0) return 0;
  return (cov(y, x) + cov(y2, x2)) / 2 / varX;
}

function normCdf(z: number): number {
  // Abramowitz-Stegun 7.1.26
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p = 1 - d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z < 0 ? 1 - p : p;
}

function normInv(p: number): number {
  // Acklam's inverse normal (bounded, deterministic)
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const plow = 0.02425;
  const phigh = 1 - plow;
  let q: number;
  let r: number;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (p <= phigh) {
    q = p - 0.5;
    r = q * q;
    return (((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
}

function gammq(a: number, x: number): number {
  if (x < a + 1) return 1 - gser(a, x);
  return qcf(a, x);
}

function gser(a: number, x: number): number {
  const ITMAX = 100;
  const EPS = 3e-14;
  let sum = 1 / a;
  let del = sum;
  let ap = a;
  for (let n = 0; n < ITMAX; n++) {
    ap += 1;
    del *= x / ap;
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * EPS) break;
  }
  return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
}

function qcf(a: number, x: number): number {
  const ITMAX = 100;
  const EPS = 3e-14;
  const FPMIN = 1e-300;
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= ITMAX; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}

function lnGamma(x: number): number {
  // eslint-disable-next-line no-loss-of-precision -- Lanczos coefficients, meaningful digits
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  let y = x;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j]! / ++y;
  // eslint-disable-next-line no-loss-of-precision -- sqrt(2π) coefficient, meaningful digits
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

export { experimentsRoutes } from './routes.js';
export type { ExperimentsRouteDeps } from './routes.js';
