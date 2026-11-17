# Content Moderation Service (:3025)

**Last Updated:** 2026-11-16
**Status: Partial** — Stage 1 pre-filter (zero-ML hard gate) + Stage 3 policy engine + human review queue live at `/moderation` (admin). ML classifiers, image hashing, gRPC, support-ticket PII remain target.

> Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).

## Live lite surface (shipped)

| Piece | Behavior |
| --- | --- |
| Pre-filter (Stage 1) | Built-in always-on rules: PII phone/email/UPI + HTML/script injection → **BLOCK**; spam (repeated chars/words, >5 emoji) → **FLAG**. Exact DB blocklist checks run in-process; admin-managed blocklist/policy regexes run in bounded worker threads (4 active workers + 8 queued passes/process, 128 patterns/pass, 100 ms regex budget). Worker queue saturation returns retryable HTTP **503**; it is not recorded as a content decision. Timeout, worker error, invalid legacy patterns and per-pass pattern-limit violations remain fail-closed **BLOCK** + review. |
| Policy engine (Stage 3) | Medical claims in product descriptions → **BLOCK** (legal flag); alcohol terms in non-alcohol category → **BLOCK**; **DB policy rules** (admin-managed regexes: pattern, BLOCK/FLAG action, optional `excludeCategories`) merge with code rules in `moderateText` |
| Decision | Any BLOCK wins, then FLAG, else ALLOW. BLOCK → `ModerationResult` + P0 review (appeal); FLAG → result + P2 review (24h SLA); ALLOW → result only |
| Review queue | `GET /moderation/queue?status=` · `PATCH /moderation/queue/:id` — APPROVE overrules result to ALLOW, REJECT keeps decision, ESCALATE marks escalatedAt. **SLA cron hook** `POST /moderation/sla-scan` (admin): PENDING reviews past priority SLA (P0 = 24h, P2 = 48h) → status ESCALATED + `escalatedAt`; optional `olderThanMs` override; idempotent |
| Endpoints | `POST /moderation/moderate`, `GET/POST /moderation/blocklist`, `DELETE /moderation/blocklist/:id`, `GET/POST /moderation/rules`, `PATCH/DELETE /moderation/rules/:id` (admin) |
| Integration seam | `moderateText` exported; catalog/ratings/support gRPC hooks are target (catalog is read-only today) |

**Not yet:** ML classifiers (DistilBERT/CLIP/XGBoost — advisory only per invariant), NSFW + near-duplicate image hashing, OpenSearch review UI, support-ticket PII redaction/routing. (SLA cron + escalation now live via `POST /moderation/sla-scan`.)

## Scope

| Content Type          | Source                   | Auto-Moderation                                              | Fallback                                  |
| --------------------- | ------------------------ | ------------------------------------------------------------ | ----------------------------------------- |
| Product descriptions  | Catalog service          | Profanity filter, policy rule engine                         | Human review queue                        |
| Product images        | Catalog service (upload) | NSFW classifier, text overlay detection, near-duplicate hash | Human review queue                        |
| Customer reviews      | Ratings service          | Profanity + spam + sentiment (toxicity score > 0.8 → flag)   | Auto-publish if clean; flag if borderline |
| Rider/Partner reviews | Ratings service          | Same pipeline as Buyer reviews                               | Same pipeline                             |
| Support tickets       | Support service          | PII redaction, urgency classification, topic routing         | Auto-routed by topic                      |
| Restaurant menu items | Partner app              | Policy checks (restricted items, mislabeled categories)      | Human review queue                        |

## Moderation Pipeline

```
Content Submitted
    │
    ▼
┌─────────────────────────────────────┐
│  Stage 1: Pre-filter (bounded)      │
│  Exact match + isolated regex worker│
│  Immediate BLOCK on hits            │
└──────────┬──────────────────────────┘
           │
           ▼
┌─────────────────────────────────────┐
│  Stage 2: ML Classifiers (sub-100ms)│
│  ┌──────────┐  ┌──────────┐        │
│  │ Profanity│  │ NSFW     │        │
│  │ Detector │  │ Detector │        │
│  └──────────┘  └──────────┘        │
│  ┌──────────┐  ┌──────────┐        │
│  │ Spam     │  │ Near-Dup │        │
│  │ Detector │  │ Hash     │        │
│  └──────────┘  └──────────┘        │
└──────────┬──────────────────────────┘
           │
           ▼
┌─────────────────────────────────────┐
│  Stage 3: Policy Engine (in-process)│
│  Category-specific rules:           │
│  - Medical claims in food desc      │
│  - Alcohol in non-alcohol category  │
│  - Restricted items by region       │
┌─────────────────────────────────────┐
│           Decision                  │
│  ALLOW ───→ Content published       │
│  FLAG  ───→ Human review queue      │
│  BLOCK ───→ Content rejected + log  │
└──────────┬──────────────────────────┘
           │ (FLAG only)
           ▼
┌─────────────────────────────────────┐
│  Human Review Queue                 │
│  OpenSearch-powered review UI       │
│  24h SLA for review completion      │
│  Escalation: unresolved > 48h → ops │
│  Reviewer: APPROVE / REJECT / ESC   │
└─────────────────────────────────────┘
```

### Stage 1: Pre-filter

Zero-ML, always-on rules:

| Rule                                                 | Target                            | Action                    |
| ---------------------------------------------------- | --------------------------------- | ------------------------- |
| Blocklist match                                      | Descriptions, reviews, menu items | BLOCK                     |
| Regex: phone/email/UPI in reviews                    | Reviews                           | BLOCK + flag for PII leak |
| Regex: HTML/script injection                         | All text                          | BLOCK                     |
| Known spam patterns (repeated text, excessive emoji) | Reviews                           | FLAG                      |

### Admin-configured regex safety

Administrator-controlled blocklist and policy regexes are never compiled or evaluated on the API event loop.

- Each evaluation uses a short-lived Node worker thread with a 1 second startup ceiling and a 100 ms regex-execution budget, a 256-character pattern ceiling, bounded V8 heap/stack and a hard termination path.
- A process runs at most four regex workers concurrently and holds at most eight additional passes in a FIFO admission queue. A queued pass waits no longer than 2.5 seconds; work beyond the active + queued cap is rejected immediately. There is no unbounded queue.
- Worker queue saturation or queue-wait expiry raises HTTP **503** `MODERATION_CAPACITY` with `Retry-After: 3`. It is thrown before `ModerationResult` or review creation, so capacity pressure is not persisted as a policy BLOCK. Clients must retry with bounded backoff and jitter.
- Each pass accepts at most 128 patterns. Exceeding that configuration ceiling remains fail-closed with `MODERATION_REGEX_PATTERN_LIMIT`; invalid legacy patterns remain `MODERATION_REGEX_INVALID` BLOCKs.
- Regex execution timeout and worker startup/runtime failure remain fail-closed BLOCKs (`MODERATION_REGEX_TIMEOUT`, `MODERATION_REGEX_WORKER_ERROR`) with review creation. Never fall back to main-thread `RegExp`.
- New and updated admin regexes are syntax-validated using the same bounded worker before persistence. If that worker pool is saturated, the admin create/update endpoint returns the same retryable 503 instead of reporting an invalid-pattern 400 or mutating the rule.
- Low-cardinality telemetry is exposed through `moderation_regex_*_total` counters, `moderation_regex_workers_active` / `moderation_regex_workers_queued` gauges, and worker-duration / queue-wait histograms. Labels use only a closed outcome vocabulary; content, patterns, IDs and PII are never metric labels.
- Operators must inspect existing blocklist/policy rules after rollout. Any invalid pattern or pattern that repeatedly reaches the 100 ms guard must be replaced or removed through the admin workflow. Do not relax the timeout or use a main-thread fallback to restore availability.

This is a bounded-execution mitigation, not a claim that JavaScript regex matching is linear-time. Monitor queue rejects, queue wait, timeout and worker-error rates during rollout.
### Stage 2: ML Classifiers

| Classifier           | Model                                                             | Threshold                         | Purpose                                                   |
| -------------------- | ----------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------- |
| Profanity            | Fine-tuned DistilBERT (multilingual, Hindi + English)             | Score > 0.9 → BLOCK, > 0.7 → FLAG | Product descriptions, reviews, menu items                 |
| NSFW image           | CLIP-based classifier                                             | Score > 0.85                      | Product images                                            |
| Spam                 | XGBoost (25 features: account age, text patterns, image metadata) | Score > 0.8 → FLAG                | Reviews, support tickets                                  |
| Near-duplicate image | Perceptual hash (pHash) + HNSW index                              | Hamming distance < 10             | Product images (prevent listing reuse across fake stores) |
| Toxicity             | RoBERTa-based (HateBERT)                                          | Score > 0.8                       | Reviews, support tickets                                  |

### Stage 3: Policy Engine

Rules enforced per content category, configured via PostgreSQL:

| Rule                                                     | Trigger                     | Action                          |
| -------------------------------------------------------- | --------------------------- | ------------------------------- |
| Medical claims ("cures disease")                         | Food description            | BLOCK + flag for legal review   |
| Alcohol in non-alcohol category                          | Menu item                   | BLOCK                           |
| Restricted ingredient (region-specific)                  | Menu item by store location | BLOCK                           |
| Mislabeled category (e.g., "Dal Makhani" in "Beverages") | Menu item                   | FLAG — suggest correct category |
| Price > 3x market avg for same item                      | Menu item                   | FLAG — possible pricing fraud   |

## Human Review Queue

| Priority | Criteria                       | SLA | Reviewer               |
| -------- | ------------------------------ | --- | ---------------------- |
| P0       | BLOCK appeal from partner      | 1h  | Content team lead      |
| P1       | NSFW classifier flag           | 4h  | Content team           |
| P2       | Profanity flag, policy flag    | 24h | Content team           |
| P3       | Spam flag, near-duplicate flag | 48h | Automated batch review |

Review UI: OpenSearch dashboard with filtered views per content type. Reviewer actions: APPROVE / REJECT / ESCALATE.

## Data Model

| Entity             | Key Fields                                                         | Persistence | TTL                |
| ------------------ | ------------------------------------------------------------------ | ----------- | ------------------ |
| `ModerationResult` | contentId, contentType, decision, scores[], reviewerId, reviewedAt | PostgreSQL  | Indefinite (audit) |
| `BlocklistEntry`   | pattern, type (exact/regex), source, expiresAt                     | PostgreSQL  | Configurable       |
| `ImageHash`        | contentId, pHash, storeId, uploadedAt                              | PostgreSQL  | 90 days            |
| `ReviewQueue`      | contentId, contentType, priority, assignedTo, status, escalatedAt  | PostgreSQL  | Until resolved     |
| `PolicyRule`       | category, rule, action, enabled                                    | PostgreSQL  | Configurable       |

## Key Invariants

- **Automation is the goal, but humans are the fallback.** Every FLAG has a 24h review SLA. Unresolved FLAGs escalate to
  ops.
- **No ML model is a hard gate.** ML scores are advisory below configurable thresholds. The pre-filter (Stage 1) is the
  only hard gate — it uses deterministic rules.
- **Admin regexes cannot block the API event loop.** Evaluation and syntax validation run in bounded worker threads. Capacity exhaustion returns retryable 503 without a policy decision; timeout, worker failure, pattern-limit and invalid legacy patterns remain fail-closed.
- **BLOCK decisions are reversible on appeal.** A BLOCK'd partner can appeal via support. The content team reviews and
  can overrule (logged in audit table).
- **Near-duplicate image detection cross-references all stores.** A product image uploaded to one store that matches
  another store's image within hamming < 10 is flagged for manual review (possible listing farm).

## Integration Points

| Service         | Interaction                                     | Protocol                      |
| --------------- | ----------------------------------------------- | ----------------------------- |
| Catalog (:3001) | Product description moderation on create/update | gRPC `ModerateText(req)`      |
| Ratings (:3016) | Review moderation on submit                     | gRPC `ModerateReview(req)`    |
| Support (:3009) | Ticket PII redaction + routing                  | gRPC `RedactAndRoute(ticket)` |
| Partner app     | Menu item policy check                          | HTTP                          |

## References

- ARCHITECTURE.md: Service listing at port 3025
- API.md: `/v1/moderation` endpoint
- SECURITY.md: Content safety, PII handling
- FRAUD_DETECTION.md: Adjacent fraud surface (policy engine coordination)
