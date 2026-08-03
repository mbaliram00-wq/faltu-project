# Fraud Detection Service (:3023)

**Last Updated:** 2026-08-03
**Status: Partial** — Tier 1 rule engine live on order creation (`@faltu/modules/risk-engine/src/order-fraud.ts`): temporal-anomaly, amount-spike, address velocity (Redis 1h window, >2 distinct accounts), device velocity (24h window, >5 accounts); `FraudScore` audit row per order. Tier-3 LLM advisory live (rules score > 0.6 → Ollama via `@faltu/ai-gateway`, `LLM_ENABLED=1`; logged, never used in decision). Tier 2 (ML ensemble) ❌.

> Target / design document. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Real-time fraud detection across order, payment, rider, and account surfaces. Every transaction scored in under 200ms.
> False positives reviewed and fed back into the training loop.

## Design Principles

1. **Real-time scoring, not batch** — Every payment and order event is scored synchronously before acceptance. Blocked
   transactions never reach fulfilment.
2. **Three-tier detection** — Rules catch known patterns, ML catches novel patterns, LLM catches context-dependent
   abuse.
3. **Low friction default** — 95%+ of users never hit a fraud check. Checks escalate progressively with risk score.
4. **Feedback loop** — Every manual review result (confirmed fraud / false positive) retrains the model within 24h.

## Detection Tiers

### Tier 1: Rule-Based (Sub-50ms)

Always-on, zero-ML-dependency rules that run on every transaction:

| Rule                                                      | Trigger                          | Action                           |
| --------------------------------------------------------- | -------------------------------- | -------------------------------- |
| Velocity: same card, >3 orders in 10min                   | >3 orders                        | Manual review                    |
| Velocity: same device, >5 accounts in 24h                 | >5 accounts                      | Block account creation           |
| Geo-anomaly: order address ≠ device GPS                   | >1km discrepancy                 | Flag + OTP verification          |
| Temporal anomaly: order at 3AM from new account           | Account age <24h + time 12AM-5AM | Require OTP + extra verification |
| Amount spike: >3σ from user 7-day avg                     | >3σ                              | Manual review                    |
| New device + new payment method + rush order              | All three present                | Require 3DS                      |
| Same delivery address, different accounts, same 1h window | >2 accounts                      | Flag for batch fraud review      |

### Tier 2: ML Ensemble (Sub-150ms)

Feature-engineered XGBoost model + isolation forest for anomaly detection:

| Model               | Purpose                        | Features                                                                                                          | Retrain Frequency |
| ------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------------- |
| XGBoost classifier  | Payment fraud probability      | 47 features: device fingerprint, velocity, amount, time, Partner, card BIN, IP geo, account age, session duration | Daily             |
| Isolation Forest    | Unsupervised anomaly detection | Same feature set                                                                                                  | Weekly            |
| LSTM sequence model | Account takeover detection     | Login events, order patterns, device changes over 7-day window                                                    | Weekly            |

**Feature pipeline** (in process, not streaming):

1. FeatureService aggregates raw events into feature vectors
2. Features cached in Redis (TTL: 5min) for same-user repeat checks
3. Missing features default to population median — never block on data gaps

**Scoring:**

Each rule contributes a severity weight (0.1–1.0) based on rule criticality:

```
rules_score = max(rule_weights)  -- highest severity rule triggered wins
fraud_score = max(rules_score, 0.5 * xgb_score + 0.3 * lstm_score + 0.2 * iforest_score)
```

`rules_score` dominates because rules are zero-false-negative on known patterns. A single critical rule trigger (e.g.,
velocity > threshold) sets `rules_score = 1.0`, which immediately BLOCKs regardless of ML scores.

### Tier 3: LLM-Augmented (Sub-2s)

Triggered only when Tier 1+2 score > 0.6 (ambiguous cases). Qwen2 7B receives:

```
Context: order_id, user_history_summary, device_fingerprint,
         geo_data, rule_triggers, ml_scores
Prompt: "Explain why this transaction might be fraudulent.
         Rate confidence 0-1. Suggest specific verification step."
```

| LLM Use Case                  | Trigger                                    | Output                                    |
| ----------------------------- | ------------------------------------------ | ----------------------------------------- |
| GPS spoofing detection        | Tier 2 score > 0.6 + geo anomalies         | Reasoning + confidence + suggested action |
| Payment fraud reasoning       | Tier 2 score > 0.6 + new payment method    | Structured fraud assessment               |
| Account takeover confirmation | Login from new device + Tier 2 score > 0.7 | Confidence score + evidence summary       |

LLM output is advisory — never blocks directly. Final decision always made by the score ensemble.

## Architecture

```
Order Service (:3002) / Payment Service (:3004)
    │
    ▼
┌──────────────────────────────────────────┐
│  Fraud Detection Service (:3023)          │
│                                          │
│  ┌─────────┐  ┌──────────┐  ┌─────────┐ │
│  │ Tier 1  │  │ Tier 2   │  │ Tier 3  │ │
│  │ Rules   │→ │ ML       │→ │ LLM     │ │
│  │ Engine  │  │ Ensemble │  │ Reasoner│ │
│  └─────────┘  └──────────┘  └─────────┘ │
│       │            │            │         │
│       ▼            ▼            ▼         │
│  ┌───────────────────────────────────────────┐│
│  │  Score Aggregator                         ││
│  │  final = max(rules_score, ml_ensemble)    ││
│  │  llm_score logged, not used in decision   ││
│  └───────────────────────────────────────────┘│
└──────────────────────────────────────────┘
    │
    ▼
Decision (ALLOW / REVIEW / BLOCK)
    │
    ▼
Redpanda: fraud.decision.{order_id}
```

### Integration Points

| Service              | Interaction                                        | Protocol                                  |
| -------------------- | -------------------------------------------------- | ----------------------------------------- |
| Order (:3002)        | Score check on order creation + status transitions | gRPC `ScoreOrder(req, user_context)`      |
| Payment (:3004)      | Score check on payment initiation                  | gRPC `ScorePayment(req, payment_context)` |
| Notification (:3005) | Alert ops on REVIEW/BLOCK decisions                | Redpanda `fraud.alert.{severity}`         |
| Analytics (:3006)    | Log all scores + decisions for retraining          | Redpanda `fraud.decision.{order_id}`      |

## Data Model

| Entity              | Key Fields                                                                      | Persistence | TTL            |
| ------------------- | ------------------------------------------------------------------------------- | ----------- | -------------- |
| `FraudScore`        | orderId, paymentId, rulesScore, mlScore, finalScore, decision, triggeredRules[] | PostgreSQL  | 90 days        |
| `FraudReview`       | scoreId, reviewerId, verdict (confirmed/dismissed), notes                       | PostgreSQL  | Indefinite     |
| `DeviceFingerprint` | deviceId, userIds[], firstSeen, lastSeen, flags                                 | Redis       | 90 days        |
| `VelocityCounter`   | key (card/device/IP/account), count, windowStart                                | Redis       | 10 min sliding |
| `AnomalyEvent`      | eventType, entityId, featureVector, anomalyScore, timestamp                     | ScyllaDB    | 30 days        |

## Key Invariants

- Fraud check is **synchronous** on order creation and payment initiation. No order enters fulfilment before scoring.
- Time budget: Tier 1+2 < 200ms p99. Tier 3 LLM runs async alongside — if it exceeds 2s, decision uses Tier 1+2 only.
- `BLOCK` decisions are logged to an append-only `fraud_block_audit` table. No soft-delete or update.
- False positives are tracked via `FraudReview` with verdict `dismissed`. Weekly review with ops team.
- Retraining pipeline: daily batch job reads `FraudReview` where verdict = `confirmed_fraud` as positive labels,
  `dismissed` as hard negatives. XGBoost retrained with 80/20 split. Deployed if AUC-ROC improves > 0.01 over current
  champion.

## Escalation Path

| Score Range | Decision | User Experience         | Ops Action                                                     |
| ----------- | -------- | ----------------------- | -------------------------------------------------------------- |
| 0.0 – 0.4   | ALLOW    | No friction             | None                                                           |
| 0.4 – 0.7   | REVIEW   | OTP verification or 3DS | Logged for monitoring; LLM advisory stored to review dashboard |
| 0.7 – 1.0   | BLOCK    | Order declined          | Alert pushed to `#fraud-alerts`                                |

## References

- ADR-019: LLM-Powered Features — Fraud detection tier 3 sourcing
- SECURITY.md: Auth, session handling, token security
- PAYMENT_ARCHITECTURE.md: Payment provider interactions, webhook verification
