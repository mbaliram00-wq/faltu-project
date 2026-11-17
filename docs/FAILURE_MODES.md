# Failure Modes

**Last Updated:** 2026-07-24
**Status: Partial**

> Taxonomy for production thinking. Stage 1 mitigations that **exist in code**: global rate limit, opaque Redis-backed session auth on domain
> routes, payment `gatewayTxId` idempotency, order state machine + OrderEvent, health checks (DB/Redis), structured
> logging with `requestId`. Multi-service circuit breakers, saga compensations, and PSP webhooks are largely **Planned**.

```mermaid
graph TB
    subgraph Detect["Detection Layer"]
        M[Monitoring Alerts]
        A[AGENTS.md Audit]
        L[Log Analysis]
        C[Customer Complaints]
    end

    subgraph Classify["Classification"]
        CRIT[Critical<br/>Revenue / Data Loss]
        HIGH[High<br/>Reliability / Trust]
        MED[Medium<br/>Architectural Smell]
    end

    subgraph Mitigate["Mitigation Layer"]
        CB[Circuit Breakers]
        ID[Idempotency]
        RL[Rate Limiting]
        RB[Rollback Plan]
    end

    Detect --> Classify
    Classify --> Mitigate
    Mitigate -->|Post-Mortem| P[Prevent Recurrence]
```

| Severity     | Count                    | Max Response Time |
| ------------ | ------------------------ | ----------------- |
| **Critical** | 10 (FM-01–FM-06, FM-14–FM-17) | Immediate         |
| **High**     | 4 (FM-07 through FM-10)  | < 15 min          |
| **Medium**   | 3 (FM-11 through FM-13)  | < 1 hour          |

## Critical Failures — Additions from 2026 Security Audit

### FM-14: Supply Chain Compromise via npm Lifecycle Scripts

**What happens:** A malicious or compromised dependency executes code during `npm install` via `postinstall` script. Attacker exfiltrates cloud credentials, npm tokens, or environment secrets. This is the single most active attack vector in 2025-2026 (Shai-Hulud worm, axios C2 campaign, Microsoft dependency confusion detection).

**Detection:**

- Unexpected network connections during install phase
- Modified binaries in `node_modules/.bin/`
- New files in project root after install

**Root cause:** `postinstall` scripts enabled globally. No `ignore-scripts=true` default. CI doesn't enforce `--frozen-lockfile`.

**Mitigation:**

- Set `ignore-scripts=true` globally in CI and development
- Allowlist only packages that genuinely need native compilation (`.node` files)
- Pin exact versions in `pnpm-lock.yaml`
- Use `pnpm install --frozen-lockfile` in CI

### FM-15: Firebase Security Rules Permissive in Production

**What happens:** Firestore database allows unauthenticated or overly broad read/write access. Attacker enumerates collections via database URL. 4.8% of Firebase apps have this issue (2026 studies). 103 of 200 iOS apps scanned in one study were vulnerable.

**Detection:**

- Firestore usage spike with no corresponding user activity
- `PERMISSION_DENIED` errors disappear (rules too permissive)
- Security researcher disclosure

**Root cause:** Rules set to `allow read, write: if true` during development and never tightened. Vibe-coding tools auto-generate permissive defaults.

**Mitigation:**

- Test rules with Firebase Emulator Suite in CI — fail build if rules are permissive
- Enforce `request.auth != null` on every collection path
- Quarterly audit of all Firestore Security Rules

### FM-16: Opaque Bearer Session Theft / Replay (Current Stage 1)

**What happens:** An attacker obtains a valid raw access credential from a compromised device, clipboard, debug screen, proxy, crash report or log and replays it while its Redis session remains active. Opaque tokens are not proof-of-possession credentials.

**Detection:**
- Investigate unexpected session creation, refresh failures and account activity reported by the user.
- Search logs only for redacted credential fields and request IDs; never log or paste the raw token.
- Review account/device context where it is actually captured. Do not assume a complete device inventory exists.

**Root cause:** Bearer credentials can be replayed by anyone who obtains the raw value. Stage 1 does not bind the access credential to a device key.

**Mitigation:**
- Require HTTPS for all production API traffic.
- Use platform secure storage on supported native clients; use HttpOnly, Secure, SameSite cookies plus CSRF protection for browser sessions.
- Do not use pasted credentials on shared devices or in production workflows.
- Keep access credentials opaque and Redis-backed; enforce expiry and session-family revocation; rotate single-use refresh credentials.
- Revoke the affected session family when compromise is suspected. Privileged step-up/MFA and DPoP remain unimplemented release gaps, not current controls.

### FM-17: Refresh Rotation and Lost-Response Recovery

**What happens:** A refresh credential is single-use. If the server consumes it and creates a successor but the response is lost, the client no longer has a valid refresh credential. A retry with the old value is rejected and the client may need to complete phone OTP sign-in again.

**Detection:**
- Monitor refresh failures and OTP re-authentication reports after network interruption.
- Distinguish an expired/consumed credential from a Redis or database outage; do not log the credential itself.

**Root cause:** Strict atomic single-use rotation prevents replay but does not currently provide a durable retry response for a lost successful response.

**Mitigation:**
- Keep single-use consumption fail-closed; do **not** add a broad grace window that makes a stolen previous credential replayable.
- Design retry-safe rotation only with a server-generated idempotency key and a bounded, securely stored successor response bound to the same client/session context.
- Until that exists, handle refresh failure as a recoverable sign-in state and require OTP re-authentication rather than silently creating a new session.

## Critical Failures (Revenue / Data Loss Risk)

### FM-01: Cache Incoherence — Stale Data Served After Mutation

**What happens:** RTK Query cache returns old data after a write. Customer sees out-of-stock item as available.

**Detection:**

- Customer complaint: "I ordered but it got cancelled"
- Audit: check cache tag invalidation in `@faltu/api`

**Root cause:** Incorrect or missing cache tag on the RTK Query endpoint.

**Mitigation:**

- All cache tags centralized in `@faltu/api` (AGENTS.md invariant)
- Auditor check #4 (Firestore in UI) and #5 (raw fetch) prevent cache bypass
- PR review: verify cache tag correctness for every API change

**Runbook:** See [RUNBOOK.md](./RUNBOOK.md) → INC-2

### FM-02: Hyperlocal Query Missing storeId

**What happens:** Product query returns global stock instead of per-store stock. Buyer orders item that's in a distant
store, not their assigned dark store.

**Detection:**

- Catalog service returns `400 HYPERLOCAL_CONSTRAINT_VIOLATION`
- Auditor check #12 (StoreId on Inventory)

**Root cause:** Frontend or service making product query without `storeId` parameter.

**Mitigation:**

- Catalog service rejects queries without `storeId` (server-side enforcement)
- Auditor scans codebase for catalog queries missing the filter

### FM-03: Non-Atomic Stock Decrement (Race Condition)

**What happens:** Two concurrent orders for the last unit both succeed. Picker can't fulfill one. Cancellation +
compensation.

**Detection:**

- Picker reports "item not on shelf" despite system showing in stock
- DB shows negative stock count

**Root cause:** Stock decrement without row-level locking.

**Mitigation:**

- `POST /v1/catalog/inventory/pick` uses `SELECT FOR UPDATE` inside Prisma `$transaction`
- Concurrent requests serialize on the row lock
- Second request gets `INSUFFICIENT_STOCK`

### FM-04: Double Settlement

**What happens:** Vendor or rider paid twice for the same order. Money leaves your account.

**Detection:**

- Financial reconciliation shows duplicate entries for same orderId
- Audit log shows two settlement records

**Root cause:** Non-idempotent webhook handler or payout processor.

**Mitigation:**

- Payment webhook: `processed_webhooks` table with unique constraint + `INSERT ON CONFLICT DO NOTHING`
- Payout processing: `idempotentOperation()` with key `payout:{orderId}`
- Earnings: `upsert` on orderId (Prisma unique constraint)
- Settlement: `idempotentOperation()` with key `settle-partner:{partnerId}:{batchKey}`

**Runbook:** See [RUNBOOK.md](./RUNBOOK.md) → INC-4

### FM-18: Failed Payout Retries

**What happens:** A payout transfer fails. Depending on the failure reason, different retry and notification strategies apply.

**Detection:**

- Payout job logs show non-terminal failure codes
- Admin dashboard `PAYOUT_FAILED` count > 0
- Recipient reports "didn't receive payment"

**Mitigation:**

| Failure Reason | Retry Behavior | Notification |
|---|---|---|
| Invalid account number | Retry 0 — requires human correction | Push + SMS to recipient: "Update bank details to receive payout" |
| IFSC code changed | Retry 0 — requires human update | Push + SMS to recipient |
| Beneficiary name mismatch | Retry 0 — requires verification | Email to recipient + admin alert |
| Bank rejection (technical) | Retry 3x at 24h intervals | Silent retry, alert ops after 3 failures |
| Insufficient funds in settlement account | Retry daily for 7 days, then escalate | P0 alert to finance team |
| PSP API timeout | Retry 3x at 5min intervals | Logged, no user notification |

After max retries: payout moves to `PAYOUT_FAILED` status. Admin dashboard shows failed payouts with retry button. A cron job re-attempts all failed payouts every Monday before the new batch.

### FM-19: Settlement Batch Failure (mid-way failure)

**What happens:** Settlement batch processing fails mid-way — some payouts completed, others stuck in PENDING.

**Detection:**

| Aspect | Detail |
|---|---|
| Detection | Temporal workflow timeout or activity failure |
| Impact | Partial batch processed (some payouts completed, some pending) |
| Recovery | Temporal retries the failed activity. If retries exhausted, the batch is marked `SETTLEMENT_FAILED`. Admin must investigate and either: (a) re-run the entire batch (idempotent — completed payouts are skipped), or (b) manually complete remaining items via admin console |
| Prevention | Each payout entry in the batch is idempotent (keyed by `settlement_id + recipient_id`). Re-running the batch is safe. |

**Runbook:** See [RUNBOOK.md](./RUNBOOK.md) §Settlement Failure Recovery.

### FM-05: Silent Error Swallow

**What happens:** Error occurs but nothing is logged. On-call has no signal. First notification is a Buyer complaint.

**Detection:**

- You can't detect what you can't see. That's the point.
- Auditor check #6 (empty catch) and #7 (console calls) catch the code patterns

**Root cause:** Empty catch blocks. `console.log` instead of structured logging. `try { } catch (e) { }`.

**Mitigation:**

- `@faltu/resilience` StructuredLogger replaces all console calls
- Auditor enforces: empty catch = CRITICAL, console.log = CRITICAL
- All error paths capture structured error code + context

### FM-06: PII in Production Bundles

**What happens:** `console.log(order)` ships to production. Order contains Buyer phone number and address. DPDP Act
compliance violation.

**Detection:**

- Auditor check #7 (console calls) at CRITICAL severity
- Log pipeline scan for phone number patterns

**Root cause:** `console.log` in non-dev code paths.

**Mitigation:**

- `@faltu/resilience` scrubs PII from structured logs
- Phone numbers masked: `+91 98765 *****`
- Auditor blocks merge on console.log in source files

## High Severity (Reliability / Trust Risk)

### FM-07: Stale Rider Location

**What happens:** Buyer sees frozen rider on map. ETA is wrong. Customer loses trust.

**Detection:**

- `lastActive` timestamp on rider Firestore document is stale
- Buyer sees rider "stuck" for > 30 seconds

**Root cause:** Firestore write rate not enforced (app flooding writes), or listener disconnect on buyer side.

**Mitigation:**

- Rider location writes rate-limited at source: max 1 write / 5 seconds
- Buyer app handles `onSnapshot` disconnect with visible UI feedback
- Auditor check #15 (rider location rate)

**Runbook:** See [RUNBOOK.md](./RUNBOOK.md) → INC-3

### FM-08: Order State Gap

**What happens:** State transition missed. Order stuck in limbo. Customer sees "order accepted" forever.

**Detection:**

- Order history shows gap in expected transition sequence
- No notification fired for a state change

**Root cause:** Notification service call failed and wasn't retried. Or state machine allowed invalid skip.

**Mitigation:**

- Every transition triggers notification via `ResilientHttpClient` with retries
- State machine validates transitions (invalid ones return 400)
- 90-second timeout on PAYMENT_CONFIRMED → STORE_ACCEPTED (auto-escalate)

**Runbook:** See [RUNBOOK.md](./RUNBOOK.md) → INC-2

### FM-09: Type Drift / Runtime Shape Mismatch

**What happens:** TypeScript compiles fine but runtime data doesn't match expected shape. Crash during peak hour.

**Detection:**

- Runtime TypeError on property access
- Auditor check #2 (zero any)

**Root cause:** `any` usage. Prisma schema out of sync with `@faltu/types`. Firestore document shape changed without
type update.

**Mitigation:**

- Zero `any` policy (CRITICAL severity)
- `@faltu/types` is the single source of domain truth
- Prisma types auto-generated from schema
- Firestore document shapes typed in `@faltu/types`

### FM-10: Cross-Service DB Access

**What happens:** Service A reads Service B's database directly. When B's schema changes, A breaks silently.

**Detection:**

- Auditor check #16 (cross-service DB)
- Import of `@faltu/db` in a service that doesn't own that table

**Root cause:** Developer takes a shortcut instead of making a REST call.

**Mitigation:**

- All inter-service communication via HTTP REST through API Gateway
- Auditor scans for direct DB imports across service boundaries
- Each service owns its tables exclusively

## Medium Severity (Architectural Smell)

### FM-11: Mock Divergence (Tests Green, Production Red)

**Root cause:** Hand-rolled test providers that don't match production behavior. `@/` aliases in Jest.

**Mitigation:** `@faltu/testing-utils` is the only source of test providers. Relative paths in tests.

### FM-12: Stale Lockfile

**Root cause:** Using `npm` or `yarn` instead of `pnpm`. Creates different dependency resolution.

**Mitigation:** Auditor check #1 (toolchain). Husky pre-commit prevents non-pnpm lockfiles.

### FM-13: Secret in Source Control

**Root cause:** Hardcoded API key or database URL in source code.

**Mitigation:** Auditor check #3 (hardcoded secrets) at CRITICAL severity. All secrets in `.env`.

## Monitoring Gaps (What We Don't Have Yet)

```mermaid
graph LR
    subgraph Current["Current Coverage"]
        I1[Infrastructure Monitoring<br/>Docker / K8s health]
        I2[Basic Log Aggregation<br/>OpenSearch]
        I3[Error Tracking<br/>Sentry]
    end

    subgraph Gaps["Gaps — Stage 2 Targets"]
        G1[APM — p99 Latency Tracking]
        G2[Firestore Cost Alerting]
        G3[SLA Breach Alerting]
        G4[Automated Settlement<br/>Reconciliation]
    end

    I1 -.->|missing| G1
    I2 -.->|missing| G3
    I3 -.->|missing| G2
    I3 -.->|missing| G4
```

| Gap                                    | Risk                                           | Planned Resolution                             | Stage   |
| -------------------------------------- | ---------------------------------------------- | ---------------------------------------------- | ------- |
| No APM                                 | Can't measure p99 latency in production        | **Stage 1:** p50/p95/p99 from structured JSON logs via OpenSearch aggregation. **Stage 2:** Datadog / OpenTelemetry instrumentation | Stage 1+ |
| No Firestore cost alerting             | Bill spike from unbounded writes               | Budget alerts + Firestore export to BigQuery   | Stage 2 |
| No order SLA breach alerting           | 10-minute promise violations detected post-hoc | Real-time SLA timer monitoring on Order events | Stage 2 |
| No automated settlement reconciliation | Double settlement detected manually            | Daily reconciliation job comparing ledgers     | Stage 2 |
