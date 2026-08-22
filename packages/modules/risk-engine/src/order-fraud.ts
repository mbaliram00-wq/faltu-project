/**
 * Order fraud scoring — Tier 1 of FRAUD_DETECTION.md (rule-based, sub-50ms).
 * Rules computable from durable data today:
 *   - Temporal anomaly: order 12AM–5AM + account < 24h old
 *   - Amount spike: > 3σ from the buyer's 7-day average
 *   - Address velocity: same delivery address, >2 distinct accounts in 1h
 *   - Device velocity: same device, >5 distinct accounts in 24h
 * Tier 2: code-able ML ensemble (device fingerprint velocity × rules) — the
 * LSTM half of the doc's ensemble stays unimplemented.
 * Card velocity needs the PSP card fingerprint the schema doesn't carry yet —
 * it lands with payment-method columns, not before.
 */
import { prisma } from '@faltu/db';

export type FraudDecision = 'ALLOW' | 'REVIEW' | 'BLOCK';

/** Domain-event sink contract (structural match with @faltu/modules/event-bus). */
export interface BusEvents {
  emit(event: string, data: unknown): Promise<void>;
}

export interface OrderFraudInput {
  /** Order total, paisa. */
  totalPaisa: number;
  /** Buyer account age in whole days (User.accountAgeDays). */
  accountAgeDays: number;
  /** Server local hour 0–23 at order time. */
  hour: number;
  /** Buyer's order totals (paisa) from the last 7 days, excluding this order. */
  recentTotalsPaisa: number[];
  /** Distinct buyer accounts seen on this delivery address in the last hour. */
  addressDistinctBuyers?: number;
  /** Distinct buyer accounts seen from this device in the last 24h. */
  deviceDistinctBuyers?: number;
}

export interface OrderFraudVerdict {
  /** max(rule weights) — doc's rules_score. */
  score: number;
  decision: FraudDecision;
  triggeredRules: string[];
  /** Tier-2 ensemble (rules × device velocity) — present only with deviceEvents. */
  tier2?: { velocityScore: number; score: number };
}

/** Rule severities (0.1–1.0 per doc); current rules map to REVIEW actions. */
const TEMPORAL_ANOMALY_WEIGHT = 0.5;
const AMOUNT_SPIKE_WEIGHT = 0.5;
const ADDRESS_BATCH_WEIGHT = 0.5;
const DEVICE_VELOCITY_WEIGHT = 0.8;

/** Doc: "order at 3AM from new account — account age <24h + time 12AM-5AM". */
const LATE_NIGHT_START_HOUR = 0;
const LATE_NIGHT_END_HOUR = 5;

/** Doc thresholds: address >2 accounts in 1h; device >5 accounts in 24h. */
const ADDRESS_BATCH_MAX_BUYERS = 2;
const DEVICE_MAX_BUYERS = 5;

/** 3σ needs a real distribution — below this the average is noise, skip. */
const MIN_HISTORY_FOR_SPIKE = 5;

/** Doc escalation bands: <0.4 ALLOW, 0.4–0.7 REVIEW, ≥0.7 BLOCK. */
export function fraudDecision(score: number): FraudDecision {
  if (score >= 0.7) return 'BLOCK';
  if (score >= 0.4) return 'REVIEW';
  return 'ALLOW';
}

/* ------------------------------ Tier 2: ML ensemble (code-able half) ------------------------------ */

/** One order fingerprint on a device (24h window, supplied by the caller). */
export interface DeviceEvent {
  deviceId: string;
  address?: string | null;
  /** ISO timestamp of the order. */
  at: string;
}

const DEFAULT_MAX_ACCOUNTS_PER_DEVICE = 4;
const DEFAULT_MAX_ADDRESSES_PER_DEVICE = 4;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Doc band for one velocity side: ≤2 → 0, 3–max → 0.5, >max → 1. */
const velocitySide = (count: number, max: number): number =>
  count > max ? 1 : count >= 3 ? 0.5 : 0;

/**
 * Device-fingerprint velocity, 0–1: distinct accounts per device blended 50/50
 * with distinct addresses per device (same thresholds). Pure + deterministic.
 */
export function deviceVelocityScore(
  events: DeviceEvent[],
  opts: { maxAccountsPerDevice?: number; maxAddressesPerDevice?: number } = {},
): number {
  const maxAccounts = opts.maxAccountsPerDevice ?? DEFAULT_MAX_ACCOUNTS_PER_DEVICE;
  const maxAddresses = opts.maxAddressesPerDevice ?? DEFAULT_MAX_ADDRESSES_PER_DEVICE;
  // ponytail: deviceId proxies the account — fingerprint events carry no buyer id
  const accounts = new Set(events.map((e) => e.deviceId)).size;
  const addresses = new Set<string>();
  for (const e of events) if (e.address) addresses.add(e.address);
  return clamp01(
    0.5 * velocitySide(accounts, maxAccounts) + 0.5 * velocitySide(addresses.size, maxAddresses),
  );
}

/** Weighted blend of the Tier-1 rules score and Tier-2 velocity score, 0–1. */
export function ensembleFraudScore(
  ruleScore: number,
  velocityScore: number,
  weights: { rule?: number; velocity?: number } = {},
): number {
  const rule = weights.rule ?? 0.7;
  const velocity = weights.velocity ?? 0.3;
  return clamp01(rule * ruleScore + velocity * velocityScore);
}

/* ------------------------------ Card velocity (mock-PSP fingerprint seam) ------------------------------ */

/** One card use (checkout) on a fingerprint — timestamp only, caller owns the window store. */
export interface CardUseEvent {
  /** ISO timestamp of the use. */
  at: string;
}

export interface CardVelocityOpts {
  /** Evaluation instant (ISO). Default: now. */
  now?: string;
  /** Trailing window minutes (FRAUD_DETECTION.md VelocityCounter: 10 min sliding). */
  windowMin?: number;
  /** Allowed orders per window — doc band ">3 orders in 10min" → default 3. */
  maxOrders?: number;
}

/**
 * Card velocity per FRAUD_DETECTION.md escalation table ("same card, >3
 * orders in 10min → Manual review"): binary 0/1 — any breach inside the
 * trailing window scores 1 and the caller escalates the decision to REVIEW.
 */
export function cardVelocityScore(events: CardUseEvent[], opts: CardVelocityOpts = {}): number {
  const now = Date.parse(opts.now ?? new Date().toISOString());
  const windowMin = opts.windowMin ?? 10;
  const max = opts.maxOrders ?? 3;
  const cutoff = now - windowMin * 60_000;
  let count = 0;
  for (const e of events) {
    const at = Date.parse(e.at);
    if (Number.isFinite(at) && at >= cutoff && at <= now) count += 1;
  }
  return count > max ? 1 : 0;
}

/* ------------------------------ Tier 3: LLM advisory ------------------------------ */

/** Doc: LLM reasoner triggered when rules score > 0.6 (ambiguous cases). */
export const LLM_TRIGGER_SCORE = 0.6;

export interface Tier3Context {
  orderId: string;
  totalPaisa: number;
  historySummary: { orderCount: number; avgTotalPaisa: number };
  triggeredRules: string[];
}

export interface LlmAdvisoryOutput {
  /** LLM confidence 0–1. Advisory only — never changes the decision. */
  confidence: number;
  reasoning?: string;
  suggestion?: string;
}

/** Structured-output prompt per FRAUD_DETECTION.md Tier 3. */
export function buildTier3Prompt(ctx: Tier3Context): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        'You are a fraud analyst for a quick-commerce platform. Given an order and its rule triggers, ' +
        'explain why it might be fraudulent and suggest one verification step. Reply in exactly this format:\n' +
        'confidence: 0.0-1.0\nreasoning: <one line>\nsuggestion: <one line>',
    },
    {
      role: 'user',
      content: [
        `order_id: ${ctx.orderId}`,
        `total_paisa: ${ctx.totalPaisa}`,
        `history: ${ctx.historySummary.orderCount} orders, avg ${ctx.historySummary.avgTotalPaisa} paisa`,
        `rule_triggers: ${ctx.triggeredRules.join(', ') || 'none'}`,
      ].join('\n'),
    },
  ];
}

const CONFIDENCE_RE = /confidence:\s*(0(?:\.\d+)?|1(?:\.0+)?)/i;

/** Parse the structured reply; null on anything unparseable (advisory is best-effort). */
export function parseLlmAdvisory(text: string): LlmAdvisoryOutput | null {
  const conf = text.match(CONFIDENCE_RE);
  if (!conf) return null;
  const line = (label: string): string | undefined => {
    const m = text.match(new RegExp(`${label}:\\s*(.+)`, 'i'));
    const v = m?.[1]?.trim();
    return v ? v : undefined;
  };
  return {
    confidence: Number(conf[1]),
    reasoning: line('reasoning'),
    suggestion: line('suggestion'),
  };
}

/** Pure scoring — history comes pre-fetched (deterministic, unit-testable). */
export function scoreOrderFraud(input: OrderFraudInput): OrderFraudVerdict {
  const triggeredRules: string[] = [];
  let score = 0;

  if (
    input.accountAgeDays < 1 &&
    input.hour >= LATE_NIGHT_START_HOUR &&
    input.hour < LATE_NIGHT_END_HOUR
  ) {
    triggeredRules.push('temporal-anomaly');
    score = Math.max(score, TEMPORAL_ANOMALY_WEIGHT);
  }

  if (input.recentTotalsPaisa.length >= MIN_HISTORY_FOR_SPIKE) {
    const n = input.recentTotalsPaisa.length;
    const mean = input.recentTotalsPaisa.reduce((a, b) => a + b, 0) / n;
    const variance =
      input.recentTotalsPaisa.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
    const sigma = Math.sqrt(variance);
    if (sigma > 0 && input.totalPaisa > mean + 3 * sigma) {
      triggeredRules.push('amount-spike');
      score = Math.max(score, AMOUNT_SPIKE_WEIGHT);
    }
  }

  if (
    input.addressDistinctBuyers !== undefined &&
    input.addressDistinctBuyers > ADDRESS_BATCH_MAX_BUYERS
  ) {
    triggeredRules.push('address-batch');
    score = Math.max(score, ADDRESS_BATCH_WEIGHT);
  }

  if (
    input.deviceDistinctBuyers !== undefined &&
    input.deviceDistinctBuyers > DEVICE_MAX_BUYERS
  ) {
    triggeredRules.push('device-velocity');
    score = Math.max(score, DEVICE_VELOCITY_WEIGHT);
  }

  return { score, decision: fraudDecision(score), triggeredRules };
}

/**
 * Score one created order against durable history and persist the decision
 * (append-only FraudScore — the doc's 90-day audit). Tier 2/3 (ML ensemble,
 * LLM advisory) read this row when they exist; `finalScore` = `rulesScore`
 * until then.
 */
export async function evaluateOrderFraud(input: {
  orderId: string;
  buyerId: string;
  totalPaisa: number;
  deviceId?: string;
  deliveryAddress?: string;
  /** TTL counter KV for velocity windows (Redis in monolith). Missing → velocity rules skipped. */
  velocityKv?: VelocityKv;
  /**
   * Tier-3 LLM advisory (FRAUD_DETECTION.md): called when rules score > 0.6,
   * output logged on FraudScore. Advisory only — decision never changes.
   * Missing → rules-only scoring.
   */
  /**
   * Tier-2 fingerprint history for this device (24h window from the caller).
   * Missing → Tier-2 skipped, result unchanged; [] → velocity 0 still blends.
   */
  deviceEvents?: DeviceEvent[];
  llmReasoner?: (ctx: Tier3Context) => Promise<LlmAdvisoryOutput | null>;
  now?: Date;
  /**
   * Optional domain-event sink (Redpanda integration, roadmap Phase 3):
   * emits `fraud.verdict` after the audit row lands. Missing → no bus traffic;
   * the FraudScore row stays authoritative.
   */
  busEvents?: BusEvents;
}): Promise<OrderFraudVerdict> {
  const now = input.now ?? new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
  const [buyer, recent] = await Promise.all([
    prisma.user.findUnique({
      where: { id: input.buyerId },
      select: { accountAgeDays: true },
    }),
    prisma.order.findMany({
      where: {
        buyerId: input.buyerId,
        id: { not: input.orderId },
        createdAt: { gte: sevenDaysAgo },
      },
      select: { totalPaisa: true },
    }),
  ]);
  const velocity = input.velocityKv
    ? await recordVelocity(input.velocityKv, {
        buyerId: input.buyerId,
        deviceId: input.deviceId,
        deliveryAddress: input.deliveryAddress,
      })
    : {};
  const verdict = scoreOrderFraud({
    totalPaisa: input.totalPaisa,
    accountAgeDays: buyer?.accountAgeDays ?? 0,
    hour: now.getHours(),
    recentTotalsPaisa: recent.map((o) => o.totalPaisa),
    addressDistinctBuyers: velocity.addressDistinctBuyers,
    deviceDistinctBuyers: velocity.deviceDistinctBuyers,
  });
  let advisory: LlmAdvisoryOutput | null = null;
  if (input.llmReasoner && verdict.score > LLM_TRIGGER_SCORE) {
    const avgTotalPaisa =
      recent.length > 0
        ? recent.reduce((a, o) => a + o.totalPaisa, 0) / recent.length
        : input.totalPaisa;
    try {
      advisory = await input.llmReasoner({
        orderId: input.orderId,
        totalPaisa: input.totalPaisa,
        historySummary: { orderCount: recent.length, avgTotalPaisa: Math.round(avgTotalPaisa) },
        triggeredRules: verdict.triggeredRules,
      });
    } catch {
      // Tier 3 is advisory — an LLM outage must never break order creation
    }
  }
  await prisma.fraudScore.create({
    data: {
      orderId: input.orderId,
      buyerId: input.buyerId,
      rulesScore: verdict.score,
      finalScore: verdict.score,
      decision: verdict.decision,
      triggeredRules: verdict.triggeredRules,
      llmScore: advisory?.confidence,
      llmReasoning: advisory?.reasoning,
      llmSuggestion: advisory?.suggestion,
    },
  });
  let tier2: { velocityScore: number; score: number } | undefined;
  if (input.deviceEvents !== undefined) {
    const velocityScore = deviceVelocityScore(input.deviceEvents);
    tier2 = { velocityScore, score: ensembleFraudScore(verdict.score, velocityScore) };
  }
  if (input.busEvents) {
    await input.busEvents.emit('fraud.verdict', {
      orderId: input.orderId,
      score: verdict.score,
      decision: verdict.decision,
      triggeredRules: verdict.triggeredRules,
      tier2,
    });
  }
  return tier2 ? { ...verdict, tier2 } : verdict;
}

/** TTL counter KV — Redis in monolith, memory Map in tests. */
export interface VelocityKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
}

const ADDRESS_WINDOW_SEC = 3_600; // doc: 1h
const DEVICE_WINDOW_SEC = 86_400; // doc: 24h

const counterKey = (prefix: string, fingerprint: string) => `fraud:${prefix}:${fingerprint}`;

async function bumpCounter(
  kv: VelocityKv,
  key: string,
  buyerId: string,
  ttlSec: number,
): Promise<number> {
  const raw = await kv.get(key);
  const buyers = new Set(raw ? (JSON.parse(raw) as string[]) : []);
  buyers.add(buyerId);
  // ponytail: read-modify-write — concurrent orders on the same fingerprint can
  // miss each other (flag, not a hard block; worst case = undercount). A Lua
  // script closes the race when velocity scoring goes hot.
  await kv.set(key, JSON.stringify([...buyers]), ttlSec);
  return buyers.size;
}

/** Register fingerprints in their velocity windows; returns distinct-buyer counts. */
export async function recordVelocity(
  kv: VelocityKv,
  input: { buyerId: string; deviceId?: string; deliveryAddress?: string },
): Promise<{ addressDistinctBuyers?: number; deviceDistinctBuyers?: number }> {
  const out: { addressDistinctBuyers?: number; deviceDistinctBuyers?: number } = {};
  if (input.deliveryAddress) {
    out.addressDistinctBuyers = await bumpCounter(
      kv,
      counterKey('addr', input.deliveryAddress),
      input.buyerId,
      ADDRESS_WINDOW_SEC,
    );
  }
  if (input.deviceId) {
    out.deviceDistinctBuyers = await bumpCounter(
      kv,
      counterKey('dev', input.deviceId),
      input.buyerId,
      DEVICE_WINDOW_SEC,
    );
  }
  return out;
}
