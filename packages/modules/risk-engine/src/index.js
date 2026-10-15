/**
 * Adaptive Risk Engine (Roadmap Phase 3.5): weighted-score login/action risk.
 * Signals: device attestation, geo velocity, IP reputation, impossible travel,
 * behavioral velocity. Tiered response: allow / step-up / block+flag / block+kill.
 * Deterministic, pure TS — feeds SessionManager termination on critical.
 */
import { haversineKm } from '@faltu/utils/geo';
const DEFAULT_MAX_SPEED_KMH = 900; // commercial flight
const DEFAULT_TRAVEL_WINDOW_SEC = 60 * 60; // 1h
const DEFAULT_RECENT_WINDOW_MS = 15 * 60 * 1000; // 15min behavioral velocity
export { haversineKm };
export function actionFor(score) {
    if (score <= 30)
        return 'allow';
    if (score <= 60)
        return 'step-up';
    if (score <= 85)
        return 'block-flag';
    return 'block-kill';
}
/**
 * Pure scoring — no IO. History comes pre-fetched; feed lookups resolved by
 * caller (deterministic, unit-testable).
 */
export function scoreRisk(input, history, ctx = {}) {
    const reasons = [];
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
            if (h.lat == null || h.lng == null)
                continue;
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
export function levelFor(score) {
    if (score <= 30)
        return 'low';
    if (score <= 60)
        return 'medium';
    if (score <= 85)
        return 'high';
    return 'critical';
}
/**
 * Runtime orchestrator: fetch history, apply IP reputation feed, record the
 * event, return verdict. Wires into login flow + SessionManager termination.
 */
export class RiskEngine {
    kv;
    ipReputation;
    historyLimit;
    constructor(kv, ipReputation, historyLimit = 10) {
        this.kv = kv;
        this.ipReputation = ipReputation;
        this.historyLimit = historyLimit;
    }
    async evaluate(input, ctx = {}) {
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
export function memRiskHistoryKv() {
    const entries = new Map();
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
export { scoreOrderFraud, evaluateOrderFraud, fraudDecision, recordVelocity, deviceVelocityScore, cardVelocityScore, ensembleFraudScore, buildTier3Prompt, parseLlmAdvisory, LLM_TRIGGER_SCORE, } from './order-fraud.js';
//# sourceMappingURL=index.js.map