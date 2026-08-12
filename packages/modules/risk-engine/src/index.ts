/**
 * Adaptive Risk Engine (Roadmap Phase 3.5): weighted-score login/action risk.
 * Signals: device attestation, geo velocity, IP reputation, impossible travel,
 * behavioral velocity. Tiered response: allow / step-up / block+flag / block+kill.
 * Deterministic, pure TS — feeds SessionManager termination on critical.
 */

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface RiskInput {
  userId: string;
  deviceId: string;
  ip: string;
  /** ISO timestamp of the auth attempt. */
  at: string;
  lat?: number;
  lng?: number;
}

export interface RiskHistoryEntry {
  deviceId: string;
  ip: string;
  at: string;
  lat?: number;
  lng?: number;
}

/** KV of last-N auth events per user (Redis list in prod, memory in tests). */
export interface RiskHistoryKv {
  push(userId: string, entry: RiskHistoryEntry): Promise<void>;
  recent(userId: string, limit?: number): Promise<RiskHistoryEntry[]>;
}

/** Third-party feed seams — default: no-op (no IP reputation without a feed). */
export interface IpReputation {
  knownBad(ip: string): Promise<boolean>;
}

export interface RiskContext {
  /** optional overrides for scoring signals (defaults below) */
  maxSpeedKmh?: number;
  travelWindowSec?: number;
  recentWindowMs?: number;
}

const DEFAULT_MAX_SPEED_KMH = 900; // commercial flight
const DEFAULT_TRAVEL_WINDOW_SEC = 60 * 60; // 1h
const DEFAULT_RECENT_WINDOW_MS = 15 * 60 * 1000; // 15min behavioral velocity

/** Distances in km (haversine). */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface RiskVerdict {
  score: number;
  level: RiskLevel;
  action: 'allow' | 'step-up' | 'block-flag' | 'block-kill';
  reasons: string[];
}

export function actionFor(score: number): RiskVerdict['action'] {
  if (score <= 30) return 'allow';
  if (score <= 60) return 'step-up';
  if (score <= 85) return 'block-flag';
  return 'block-kill';
}

/**
 * Pure scoring — no IO. History comes pre-fetched; feed lookups resolved by
 * caller (deterministic, unit-testable).
 */
export function scoreRisk(input: RiskInput, history: RiskHistoryEntry[], ctx: RiskContext = {}): RiskVerdict {
  const reasons: string[] = [];
  let score = 0;
  const maxSpeed = ctx.maxSpeedKmh ?? DEFAULT_MAX_SPEED_KMH;
  const travelWindowSec = ctx.travelWindowSec ?? DEFAULT_TRAVEL_WINDOW_SEC;
  const recentWindowMs = ctx.recentWindowMs ?? DEFAULT_RECENT_WINDOW_MS;
  const atMs = Date.parse(input.at);

  // --- device attestation (High weight) ---
  const knownDevice = history.some((h) => h.deviceId === input.deviceId);
  if (!knownDevice) {
    score += 25;
    reasons.push('new-device');
  }

  // --- impossible travel (Critical) ---
  if (input.lat != null && input.lng != null) {
    for (const h of history) {
      if (h.lat == null || h.lng == null) continue;
      const dtSec = Math.abs(atMs - Date.parse(h.at)) / 1000;
      if (dtSec <= travelWindowSec) {
        const d = haversineKm({ lat: input.lat, lng: input.lng }, { lat: h.lat, lng: h.lng });
        if (d > 500) {
          score += 45;
          reasons.push('impossible-travel');
          break;
        }
        if (d > maxSpeed * (dtSec / 3600) + 100) {
          score += 25;
          reasons.push('geo-velocity');
        }
      }
    }
  }

  // --- behavioral velocity (Medium): auths within window ---
  const burst = history.filter((h) => atMs - Date.parse(h.at) <= recentWindowMs).length;
  if (burst >= 3) {
    score += Math.min(20, burst * 5);
    reasons.push('auth-burst');
  }

  return { score: Math.min(100, score), level: levelFor(score), action: actionFor(score), reasons };
}

export function levelFor(score: number): RiskLevel {
  if (score <= 30) return 'low';
  if (score <= 60) return 'medium';
  if (score <= 85) return 'high';
  return 'critical';
}

/**
 * Runtime orchestrator: fetch history, apply IP reputation feed, record the
 * event, return verdict. Wires into login flow + SessionManager termination.
 */
export class RiskEngine {
  private readonly kv: RiskHistoryKv;
  private readonly ipReputation?: IpReputation;
  private readonly historyLimit: number;

  constructor(kv: RiskHistoryKv, ipReputation?: IpReputation, historyLimit = 10) {
    this.kv = kv;
    this.ipReputation = ipReputation;
    this.historyLimit = historyLimit;
  }

  async evaluate(input: RiskInput, ctx: RiskContext = {}): Promise<RiskVerdict> {
    const history = await this.kv.recent(input.userId, this.historyLimit);
    let verdict = scoreRisk(input, history, ctx);
    if (this.ipReputation && (await this.ipReputation.knownBad(input.ip))) {
      verdict = { ...verdict, score: 100, level: 'critical', action: 'block-kill', reasons: [...verdict.reasons, 'bad-ip'] };
    }
    await this.kv.push(input.userId, { deviceId: input.deviceId, ip: input.ip, at: input.at, lat: input.lat, lng: input.lng });
    return verdict;
  }
}

/** In-memory history for tests/dev. */
export function memRiskHistoryKv(): RiskHistoryKv & { entries: Map<string, RiskHistoryEntry[]> } {
  const entries = new Map<string, RiskHistoryEntry[]>();
  return {
    entries,
    async push(userId, entry) {
      const list = entries.get(userId) ?? [];
      list.push(entry);
      entries.set(userId, list);
    },
    async recent(userId, limit = 10) {
      const list = entries.get(userId) ?? [];
      return list.slice(-limit);
    },
  };
}

export {
  scoreOrderFraud,
  evaluateOrderFraud,
  fraudDecision,
  recordVelocity,
  deviceVelocityScore,
  ensembleFraudScore,
  buildTier3Prompt,
  parseLlmAdvisory,
  LLM_TRIGGER_SCORE,
} from './order-fraud.js';
export type {
  FraudDecision,
  OrderFraudInput,
  OrderFraudVerdict,
  VelocityKv,
  DeviceEvent,
  Tier3Context,
  LlmAdvisoryOutput,
} from './order-fraud.js';
