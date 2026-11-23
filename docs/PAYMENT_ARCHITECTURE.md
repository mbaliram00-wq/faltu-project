# Payment Architecture & Multi-PSP Resilience

**Last Updated:** 2026-11-23
**Status: Partial**

> **Current source authority:** [API.md](./API.md), [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md), `packages/modules/payment/src/routes.ts`, `service.ts` and `apps/backend/monolith/src/server.ts`. Source-verified 2026-11-23; exact-head CI, bank settlement and Android acceptance remain unverified.
>
> **Production checkout is COD-only.** Experimental YouPI hosted checkout is non-production only: `YOUPI_SANDBOX_ENABLED=1` is rejected in production. New Razorpay and mock online checkout are retired. Preserve historic Razorpay records and outstanding refund/reconciliation liabilities.

## Stage 1 — Live payment flow

| Boundary | Current monolith behavior |
| --- | --- |
| New online session | `POST /payments/checkout` accepts optional `provider: 'youpi'` only; without approved sandbox it fails `ONLINE_PAYMENT_UNAVAILABLE` |
| Price and owner | Validated against the authoritative order, in **integer paisa**, before and after gateway I/O |
| Retry | Optional `Idempotency-Key` and database uniqueness prevent duplicate sessions; mismatched replay conflicts |
| Session link | Hosted URL returned only after provider session is durably linked to the internal payment and order remains payable |
| Buyer confirmation | `POST /payments/:id/confirm` is **disabled (403)** in the composed monolith |
| Legacy callback | `POST /payments/webhook` is **disabled (404)** in the composed monolith |
| YouPI webhook | `POST /payments/youpi/webhook` is sandbox-only: verifies raw-body HMAC, IDs and amount, deduplicates in PostgreSQL and responds `confirmed: false` |
| Refunds | YouPI and disconnected historic Razorpay refund execution fail closed, not marked paid |

A signed callback, browser success, UTR or `202` advisory receipt **does not** prove bank settlement, authorize an order state transition or consume inventory. Current source sets `razorpayProvider = undefined`, `disableClientConfirm: true`, and `disableLegacyWebhook: true`.

```mermaid
sequenceDiagram
  participant Buyer
  participant API as Monolith
  participant DB as PostgreSQL
  participant PSP as YouPI sandbox
  Buyer->>API: COD order
  API-->>Buyer: COD workflow
  opt Authorized isolated sandbox
    Buyer->>API: POST /payments/checkout
    API->>DB: Create PENDING payment
    API->>PSP: Create hosted session
    API->>DB: Persist session correlation
    API-->>Buyer: Hosted URL (if still payable)
    PSP->>API: Signed advisory callback
    API->>DB: Deduplicate receipt only
    API-->>PSP: 202 confirmed=false
  end
```

**Historical design boundary:** Everything below about Rust traits, multi-PSP registry, Razorpay as the primary new provider, automatic capture/reconciliation, payout failover, 3DS and BNPL is an **unimplemented/obsolete proposal**. Do not execute the legacy confirmation, payout or webhook examples as operational runbooks. [YOUPI_SANDBOX_TESTING.md](./YOUPI_SANDBOX_TESTING.md) contains isolated testing prerequisites; the [current release gates](./audit/RELEASE_VERIFICATION_GATES_2026-11-23.md) remain blocking.

## Design Principles (historical target; not deployed)

1. **Multi-PSP by default** — No single provider is a single point of failure.
2. **Idempotence is absolute** — Every payment event is idempotent at the application and database level.
3. **Circuit breakers prevent cascading failure** — A failing PSP is isolated within seconds.
4. **Reconciliation is automated** — Daily diff between PSP settlement reports and local ledger.

> **Circuit breaker override:** Payment Service overrides the default count-based circuit breaker (ARCHITECTURE.md) with
> a percentage-based threshold (5% error in 30s) for finer-grained PSP failover.

## Provider Architecture

### PaymentProvider Trait (Rust)

```rust
#[async_trait]
pub trait PaymentProvider: Send + Sync {
    async fn create_checkout(&self, amount: Paisa, currency: &str, metadata: HashMap<String, String>) -> Result<CheckoutSession, PaymentError>;
    async fn verify_webhook(&self, payload: &[u8], signature: &str) -> Result<WebhookEvent, PaymentError>;
    async fn process_refund(&self, transaction_id: &str, amount: Paisa) -> Result<RefundResult, PaymentError>;
    async fn health(&self) -> Result<ProviderHealth, PaymentError>;
}
```

Note: `Paisa` is the canonical integer currency unit (₹1 = 100 paisa) enforced at the type level — amount confusion
between currencies is a compile-time error, not a runtime incident.

### Provider Registry

| Provider | Role | Geography | Circuit Breaker Threshold | | --- |
----------|------|-----------|--------------------------| | Razorpay | Primary | India (cards, UPI, netbanking) | 5%
error rate over 30s window | | PhonePe | Fallback PG | India (UPI-first) | 5% error rate over 30s window | | Stripe |
International fallback | Global (cards, wallets) | 5% error rate over 30s window |

### Circuit Breaker States

```
CLOSED (normal) → OPEN (5xx > 5% in 30s) → HALF_OPEN (probe after 15s) → CLOSED or OPEN
```

- State persisted in Redis per provider.
- On OPEN: all new checkout requests route to the next healthy provider in the registry.
- On recovery (HALF_OPEN → CLOSED): traffic gradually shifts back to primary.

### PSP Timeout Configuration (per PaymentProvider)

| Provider | Session Creation | Status Poll | Webhook Idle |
|---|---|---|---|
| Razorpay (primary) | 8s | 10s | 10 min |
| PhonePe (failover) | 10s | 15s | 10 min |
| Stripe (backup) | 6s | 8s | 10 min |

If session creation exceeds timeout → circuit breaker opens → failover to next provider. Poll timeout opens per-provider circuit breaker.

## Transaction Lifecycle

### State Machine

> **Target design.** Live Payment statuses are only `PENDING | CONFIRMED | FAILED | REFUNDED`
> (`packages/modules/payment/src/types.ts`) — no separate capture step.

```
INITIATED → PENDING → CAPTURED → SETTLED
              └→ FAILED
              └→ REFUNDED
```

- **INITIATED:** Checkout session created with provider.
- **PENDING:** User redirected to provider's payment page.
- **CAPTURED:** Webhook received, payment confirmed by provider.
- **SETTLED:** Funds transferred to Faltu's merchant account (async, tracked via reconciliation).
- **FAILED:** Payment declined, expired, or errored.
- **REFUNDED:** Full or partial refund processed.

### 3DS / SCA Authentication

RBI mandates Strong Customer Authentication (SCA) for card payments above ₹5,000 and all first-time card uses. The PSP SDK handles the 3DS challenge UI, but the backend must handle timeouts and fallbacks:

| Scenario | Handling |
|---|---|
| 3DS challenge completes successfully | PSP webhook `payment.captured` → complete order as normal |
| 3DS challenge times out (user abandons) | PSP webhook `payment.failed` with reason `authentication_failed` → cancel order, release inventory |
| 3DS challenge fails (wrong OTP, expired) | Same as timeout — cancel order, release inventory |
| Card not enrolled in 3DS | PSP falls back to non-3DS capture (liability shift to merchant) |

**Timeout:** If 3DS challenge page is displayed and no webhook received within 10 minutes, the Payment Service cancels the payment session and releases inventory. The buyer sees "Payment timed out — please try again."

**State machine:** Add `AWAITING_AUTHENTICATION` as a transient state between `PENDING_PAYMENT` and `CAPTURED`. If 3DS is required, transition: `PENDING_PAYMENT → AWAITING_AUTHENTICATION → CAPTURED`. If no 3DS: `PENDING_PAYMENT → CAPTURED`.

### Idempotency Key Strategy

> **Stage 1 reality:** dedup is keyed by `gatewayTxId` — `ProcessedWebhook.gatewayTxId` and
> `Payment.gatewayTxId` are `@unique`; confirm uses an atomic `PENDING → CONFIRMED` conditional
> update, so concurrent duplicate webhooks cannot double-confirm (side effects fire once).

| Operation | Idempotency Key | Scope |
| --- | ----------- | --- |
| Checkout creation | `userId:vendorId:amount` | Application-level dedup |
| Webhook/confirm processing | `gatewayTxId` | `ProcessedWebhook` upsert (`@unique`) |
| Refund | `transactionId:attempt` | Upsert on refund table |

## Webhook Processing Flow

```
Provider Webhook
    │
    ▼
Payment Service
    ├─ Verify signature (provider-specific HMAC)
    ├─ Dedup check via processed_webhooks (INSERT ON CONFLICT DO NOTHING)
    ├─ If duplicate → return 200 (idempotent)
    ├─ Update Transaction status
    ├─ On CAPTURED:
    │     ├─ PATCH Order status → Confirmed (via REST, idempotent)
    │     └─ Publish payment.captured event (Redpanda)
    └─ On FAILED:
          └─ PATCH Order status → Failed (via REST)
```

## Reconciliation

### Daily Settlement Reconciliation

1. Fetch settlement report from each PSP (Razorpay settlement API, PhonePe report, Stripe balance transactions).
2. Diff against local `Transaction` table for the same period.
3. Flag mismatches:
   - **Missing local transaction** → PSP has a payment we don't know about. Investigate webhook delivery failure.
   - **Missing PSP transaction** → We recorded a payment the PSP doesn't have. Could be test data or race condition.
   - **Amount mismatch** → Provider fees changed or partial settlement. Investigate.

### Weekly Payout Reconciliation

1. Aggregate settled payments per Partner/rider.
2. Cross-reference with payout jobs.
3. Flag any Partner/rider with pending settlements > 7 days.

### Settlement Discrepancy Resolution

| Discrepancy | Owner | SLA | Resolution |
|---|---|---|---|
| PSP under-report | Finance | 48h | File dispute with PSP, adjust in next batch |
| PSP over-report | Finance | 48h | Credit hold — do not release excess until verified |
| Missing payout entry | Engineering | 24h | Check Temporal workflow, re-run if safe |
| Amount > 5% variance | Finance | 4h | Escalate to CFO — possible systemic error |

All discrepancies logged to `settlement.discrepancy` Redpanda topic. Monthly reconciliation report generated for audit.

### Automated Reconciliation Rules

**Automated reconciliation rules (run daily):**

| Mismatch Type | Auto-Resolution |
|---|---|
| Missing local txn (PSP has it, DB doesn't) | Create Transaction record from PSP webhook data, flag for audit |
| Missing PSP txn (DB has it, PSP doesn't) | If created > 24h ago and no PSP response → cancel order, flag for manual review |
| Amount mismatch < ₹10 | Adjust local record to match PSP (rounding differences) |
| Amount mismatch > ₹10 | Flag for manual review, escalate to finance team within 24h |

All auto-resolutions are logged to `payment.reconciliation` events in Redpanda.

## Failure Modes & Mitigations

| Failure Mode | Detection | Mitigation | | --- | -------------|-----------|------------| | PSP 5xx errors | Circuit
breaker trips (5% error in 30s) | Auto-failover to next healthy provider | | Webhook delivery failure | No webhook
received within 5 min of checkout | Poll PSP order status API (cron job every 5 min) | | Duplicate webhook |
`processed_webhooks` unique constraint | Return 200, no side effects | | Partial payment | Amount mismatch in
reconciliation | Flag for manual review, auto-refund excess | | Refund failure | PSP returns error on refund | Retry
with exponential backoff (max 3), escalate to Ops |

## Database Schema (Key Tables)

> **Stage 1 reality:** there is **no** `transactions`, `reconciliation_log`, or `processed_webhooks`
> with the columns below. Live models (`packages/db/prisma/schema.prisma`): `Payment`
> (orderId, status `PENDING|CONFIRMED|FAILED|REFUNDED`, gatewayTxId, amountPaisa, provider) and
> `ProcessedWebhook` (`id`, `gatewayTxId @unique`, `processedAt`). Tables below are target design.

### `transactions`

| Column | Type | Notes | | --- | --------|------|-------| | id | UUID | PK | | provider_id | VARCHAR | `razorpay`,
`phonepe`, `stripe` | | provider_tx_id | VARCHAR | PSP's transaction ID | | provider_session_id | VARCHAR | PSP's
checkout session ID | | amount | INTEGER | In paisa | | currency | VARCHAR | `INR` | | status | ENUM |
`initiated → pending → captured → settled → failed → refunded` | | idempotency_key | VARCHAR | Unique, composite with
provider | | metadata | JSONB | Store-specific metadata | | created_at | TIMESTAMPTZ | | | updated_at | TIMESTAMPTZ | |

### `processed_webhooks`

| Column | Type | Notes | | --- | --------|------|-------| | id | UUID | PK | | provider_id | VARCHAR | | |
provider_event_id | VARCHAR | Unique per provider | | raw_payload | JSONB | Full webhook body for audit | | status |
VARCHAR | `processed`, `skipped_duplicate`, `failed` | | created_at | TIMESTAMPTZ | |

### `reconciliation_log`

| Column | Type | Notes | | --- | --------|------|-------| | id | UUID | PK | | provider_id | VARCHAR | | |
reconciliation_date | DATE | | | local_count | INTEGER | | | psp_count | INTEGER | | | mismatches | JSONB | Array of
mismatch records | | status | ENUM | `matched`, `mismatch`, `investigating` | | created_at | TIMESTAMPTZ | |

## Dispute / Chargeback Lifecycle

| State | Description | Owner |
|---|---|---|
| `DISPUTE_OPENED` | Buyer filed dispute with their bank/PSP | System |
| `DISPUTE_EVIDENCE_PENDING` | Platform has 7 days to submit evidence | Finance/Support |
| `DISPUTE_UNDER_REVIEW` | Evidence submitted, PSP/bank reviewing | PSP |
| `DISPUTE_WON` | Platform prevails — funds returned | System |
| `DISPUTE_LOST` | Platform loses — funds debited | System |
| `DISPUTE_ESCALATED` | Over ₹25K — escalated to legal | Legal |

**Flow:**
1. PSP webhook `chargeback.opened` → Payment Service creates Dispute record (dispute_id, order_id, amount, reason_code)
2. Support Agent receives notification in support-agent-app
3. Agent gathers evidence (delivery proof, rider GPS trail, buyer communication) and submits via PSP dashboard
4. Payment Service records evidence submission timestamp
5. PSP webhook `chargeback.resolved` → Dispute status updated to WON or LOST
6. If LOST: order marked as refunded, amount deducted from next settlement batch
7. If WON: no financial impact, dispute closed

## Future Payment Methods (Phase 4+)

### COD (Cash on Delivery) — historical provider-trait proposal; COD itself is currently supported

- **PaymentProvider trait extension:** new `CODProvider` implements `PaymentProvider` with `capture()` = rider collects cash at delivery
- **Reconciliation:** Rider deposits cash at store → store confirms → amount credited to platform
- **State machine:** `PENDING_PAYMENT → PICKED_UP → PAYMENT_PENDING_COLLECTION → PAYMENT_CONFIRMED` (when rider confirms cash received) or `PAYMENT_FAILED` (rider reports non-payment → order marked RETURNED)
- **Risk:** COD has higher fraud rate — require pre-approval (buyer credit score, order value limit)
- ponytail: full COD design needs ADR — add when COD becomes a priority feature

### BNPL (Buy Now Pay Later)

- **PaymentProvider trait extension:** new `BNPLProvider` integrates with third-party BNPL (Simpl, LazyPay, ZestMoney)
- **Credit check:** BNPL provider returns approval/decline at checkout
- **Settlement:** BNPL provider settles within T+2 (faster than cards)
- **State machine:** `PENDING_PAYMENT → BNPL_CHECK → BNPL_APPROVED → PAYMENT_CONFIRMED` or `BNPL_DECLINED → select alternative payment`
- **Return/refund:** BNPL refund goes back to the BNPL provider, not directly to buyer

## Payout PSP Failover

| Priority | Provider | Coverage | Fallback Condition |
|---|---|---|---|
| Primary | Razorpay Payout API | All India banks | N/A |
| Failover | Manual CSV export + NEFT | Partner/rider bank accounts | Razorpay API down > 2h |

If Razorpay Payout API is unavailable for > 2 hours, the system exports a CSV of pending payouts for manual NEFT processing (admin-app dashboard). Revert to Razorpay when API is restored — any payouts processed manually are marked `PAYOUT_MANUAL` in the database to prevent double payment.

## Security
