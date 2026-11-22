# Analytics Instrumentation

**Last Updated:** 2026-07-24
**Status: Partial** — `@faltu/analytics` SDK live (`packages/analytics`; batching, offline queue, PII scrub, sampling) + monolith ingest `POST /analytics/events` → `faltu.analytics` bus. ScyllaDB/S3 warehouse, enrichment (geoip), and app adoption not yet built.

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


The planned analytics rollout covers the retained mobile apps and backend. This design defines SDK choice, event taxonomy,
funnel definitions, and dashboard requirements.

---

## SDK Architecture

### Decision: Build Custom In-House Analytics (Zepto Lucid Pattern)

| Option                              | Verdict         | Rationale                                                                                                                        |
| ----------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Mixpanel / Amplitude                | ❌ Rejected     | $0.02-0.10/event at scale (5M events/day = $3K-15K/month). Vendor lock-in. PII compliance risk.                                  |
| PostHog (self-hosted)               | ❌ Rejected     | Operational overhead of ClickHouse cluster. Event volume of QC platform exceeds free tier.                                       |
| **Custom in-house (Lucid pattern)** | **✅ Selected** | Zepto built Lucid (in-house Mixpanel replacement) for < $5K/month infra cost. Full control over schema, sampling, PII scrubbing. |

### Architecture

```
Mobile App ──► Analytics SDK (@faltu/analytics)
                    │
                    ├── Batched events (every 30s / 100 events)
                    ├── Compressed JSON (gzip)
                    ├── Event buffer survives app restart (AsyncStorage)
                    │
                    ▼
          Analytics Ingestion Service (:3006)
                    │
                    ├── Validate schema (Zod)
                    ├── Scrub PII (phone, address, email)
                    ├── Enrich (geoip, device, user tier)
                    ├── Sample (1:1 hot path, 1:10 cold path)
                    │
                    ├──► ScyllaDB (hot storage, 30 days)
                    │       └── Aggregation tables for dashboards
                    │
                    └──► S3 (cold storage, 7 years)
                            └── Athena / Trino for ad-hoc queries
```

### SDK: `@faltu/analytics`

```typescript
import { analytics } from '@faltu/analytics';

// Track event
analytics.track('order_placed', {
  order_id: 'ord_123',
  store_id: 'store_456',
  total_amount: 349,
  item_count: 5,
  delivery_fee: 29,
  payment_method: 'razorpay_upi',
});

// Identify user
analytics.identify('user_789', {
  tier: 'premium',
  cohort_month: '2026-07',
  city: 'gurgaon',
});

// Screen view
analytics.screen('Catalog', { category: 'Dairy' });

// Start timed event
const timer = analytics.time('checkout_flow');
// ... checkout flow completes
timer.stop({ success: true, total_seconds: 42.3 });
```

### SDK Rules

1. No PII in event properties — user_id is pseudonymized (salted hash of phone)
2. Event names are `snake_case` — never `camelCase` or `PascalCase`
3. Event properties are flat (no nested objects) — ScyllaDB prefers flat schemas
4. Batch size: max 100 events per request or 30s interval (whichever comes first)
5. Offline queue: events stored in AsyncStorage, flushed on reconnect
6. Sampling: `@faltu/analytics` handles sampling client-side based on `sample_rate` remote config

---

## Event Taxonomy

### Naming Convention

```
{domain}:{action}
domain ∈ {app, order, payment, dispatch, delivery, picker, catalog, user, support, ads, voice, rider, kitchen}
action ∈ {viewed, clicked, started, completed, failed, cancelled, searched, filtered, shared}
```

### Standard Properties (every event)

| Property       | Type          | Example                          | Description                       |
| -------------- | ------------- | -------------------------------- | --------------------------------- |
| `event_id`     | string (uuid) | `evt_a1b2c3d4`                   | Unique event ID (dedup)           |
| `timestamp`    | ISO-8601      | `2026-07-18T10:30:00.000Z`       | Client-side event time            |
| `user_id`      | string        | `usr_a1b2c3`                     | Pseudonymized user identifier     |
| `session_id`   | string        | `sess_d4e5f6`                    | App session (reset on cold start) |
| `app_name`     | string        | `buyer-app`                      | One of 9 app names                |
| `app_version`  | string        | `1.2.3`                          | Build version                     |
| `platform`     | string        | `ios` / `android`                |
| `device_model` | string        | `iPhone15,2`                     |
| `os_version`   | string        | `17.5.1`                         |
| `network_type` | string        | `wifi` / `5g` / `4g` / `offline` |
| `city`         | string        | `gurgaon`                        | Resolved from IP (server-side)    |
| `store_id`     | string        | `store_456`                      | If scoped to a store              |

---

## Core Event Catalog

### App Lifecycle

| Event                 | Properties                                     | Purpose                                     |
| --------------------- | ---------------------------------------------- | ------------------------------------------- |
| `app:launched`        | `launch_type` (cold/warm), `previous_version`  | App open tracking                           |
| `app:backgrounded`    | `foreground_duration_seconds`                  | Session duration                            |
| `app:crash`           | `error_type`, `screen`                         | Crash rate tracking (redundant with Sentry) |
| `app:deeplink_opened` | `url`, `source` (push/universal/custom_scheme) | Deep link analytics                         |

### Order Funnel

| Event                     | Properties                                                                      | Purpose                  |
| ------------------------- | ------------------------------------------------------------------------------- | ------------------------ |
| `catalog:searched`        | `query`, `result_count`, `source` (search/voice/scan)                           | Search effectiveness     |
| `catalog:product_viewed`  | `product_id`, `category`, `source` (search/browse/recommendation)               | Product interest         |
| `cart:item_added`         | `product_id`, `quantity`, `price`, `variant`, `substitute` (true/false)         | Add-to-cart rate         |
| `cart:item_removed`       | `product_id`, `quantity`                                                        | Cart abandonment         |
| `cart:checkout_started`   | `item_count`, `total_amount`, `delivery_fee`                                    | Checkout start           |
| `order:placed`            | `order_id`, `total_amount`, `payment_method`, `delivery_fee`, `promo_code`      | Order placement          |
| `order:payment_initiated` | `order_id`, `provider` (razorpay/stripe), `amount`                              | Payment start            |
| `order:payment_completed` | `order_id`, `duration_seconds`, `success`                                       | Payment success rate     |
| `order:payment_failed`    | `order_id`, `failure_reason`, `provider`                                        | Payment failure analysis |
| `order:accepted`          | `order_id`, `accept_duration_seconds`                                           | Store/picker acceptance  |
| `order:picking_started`   | `order_id`, `picker_id`                                                         | Picking latency          |
| `order:picking_completed` | `order_id`, `pick_duration_seconds`, `item_count`, `shortage_count`             | Pick efficiency          |
| `order:ready_for_pickup`  | `order_id`, `prep_duration_seconds`                                             | Prep time tracking       |
| `order:out_for_delivery`  | `order_id`, `rider_id`, `estimated_eta_seconds`                                 | Rider assignment         |
| `order:delivered`         | `order_id`, `total_duration_seconds`, `actual_vs_estimated_eta`                 | Delivery accuracy        |
| `order:delivery_failed`   | `order_id`, `failure_reason` (wrong address, customer_unavailable, rider_issue) | Failed delivery rate     |

**buyer-mobile search events (local, not yet `catalog:searched`):** `search.opened`,
`search.query` (`q`, `category`, `total`, `backend`, `corrected`), `search.no_results`,
`search.error` — emitted via `logEvent` → Sentry breadcrumb (release) / dev console. Not yet
forwarded to the `POST /analytics/events` ingest; map to `catalog:searched` when the mobile app
wires `@faltu/analytics`.

**buyer-mobile voice events (local, same pattern):** `voice.start` (`lang`), `voice.final`
(`lang`, `confidence`), `voice.success`, `voice.cancel`, `voice.error` (`kind`) — emitted from
`useVoiceSession` via `logEvent` → Sentry breadcrumb. Not forwarded to ingest either; map into
the `voice:*` pipeline events above when the mobile app wires `@faltu/analytics`. buyer-web has
no analytics layer — its voice flow emits nothing.

### Dispatch & Rider

| Event                     | Properties                                              | Purpose                           |
| ------------------------- | ------------------------------------------------------- | --------------------------------- |
| `dispatch:offer_sent`     | `order_id`, `rider_id`, `score`, `distance_meters`      | Dispatch quality                  |
| `dispatch:offer_accepted` | `order_id`, `rider_id`, `response_time_seconds`         | Rider responsiveness              |
| `dispatch:offer_rejected` | `order_id`, `rider_id`, `reason` (too_far, busy, break) | Offer rejection analysis          |
| `dispatch:no_rider_found` | `order_id`, `search_duration_seconds`                   | Rider shortage detection          |
| `rider:location_update`   | `h3_index`, `speed_kmh`, `battery_level`                | Sampled (1:100) — fleet analytics |

### Support

| Event                        | Properties                                                                             | Purpose                |
| ---------------------------- | -------------------------------------------------------------------------------------- | ---------------------- |
| `support:ticket_created`     | `category`, `severity`, `source` (voice_ai/chat/manual)                                | Ticket volume          |
| `support:ticket_resolved`    | `ticket_id`, `resolution_type` (refund/coupon/replace), `duration_minutes`, `agent_id` | Resolution efficiency  |
| `support:voice_ai_handled`   | `intent`, `resolution` (resolved/escalated), `duration_seconds`                        | Voice AI effectiveness |
| `support:agent_copilot_used` | `ticket_id`, `suggestion_type`                                                         | Copilot adoption       |

### Voice

| Event                           | Properties                                                                   | Purpose                               |
| ------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------- |
| `voice:session_started`         | `surface` (in-app/phone-call), `language`, `store_id`                        | Voice session initiation              |
| `voice:utterance_processed`     | `intent`, `stt_confidence`, `intent_confidence`, `latency_ms`, `fallback`    | Voice pipeline accuracy & latency     |
| `voice:order_placed`            | `order_id`, `surface`, `intent` (reorder/shop), `item_count`, `total_paisa`  | Voice conversion funnel               |
| `voice:fallback_triggered`      | `stage` (stt/classifier/action/tts), `reason`, `target` (cloud/human)       | Fallback rate monitoring              |
| `voice:escalated_to_human`      | `surface`, `reason`, `duration_seconds`                                      | Escalation rate                       |
| `voice:error`                   | `stage`, `error_code`, `surface`                                             | Voice pipeline errors                 |
| `voice:tts_played`              | `surface`, `engine` (expo-speech/elevenlabs), `char_count`, `duration_ms`    | TTS usage tracking                    |
| `kitchen:voice_command_issued`  | `command`, `success`                                                         | Kitchen voice adoption                |
| `rider:voice_guidance_played`   | `turn_instruction`, `language`                                               | Rider TTS navigation                  |
| `rider:voice_guidance_error`    | `error_code`                                                                 | Rider TTS failure rate                |
| `picker:voice_command_issued`   | `command`, `success`                                                         | Picker voice adoption                 |
| `picker:voice_command_confirmed`| `item_name`, `quantity`                                                      | Picker voice confirmation accuracy    |

### Ads & Promotions

| Event                  | Properties                                                   | Purpose               |
| ---------------------- | ------------------------------------------------------------ | --------------------- |
| `ads:impression`       | `placement` (search/category/banner), `ad_id`, `partner_id`  | Ad inventory tracking |
| `ads:clicked`          | `ad_id`, `partner_id`, `placement`, `cost_per_click`         | Ad engagement         |
| `ads:attributed_order` | `ad_id`, `order_id`, `attribution_window_minutes`, `revenue` | Ad ROI                |
| `promo:code_applied`   | `promo_code`, `discount_amount`, `order_id`                  | Promo effectiveness   |
| `promo:code_expired`   | `promo_code`, `redemption_count`, `target_redemption`        | Promo performance     |

---

## Funnels

### Core Funnel: Browse → Purchase

```
catalog:searched
    │ drop: search-to-view rate
    ▼
catalog:product_viewed
    │ drop: view-to-cart rate
    ▼
cart:item_added
    │ drop: cart-to-checkout rate
    ▼
cart:checkout_started
    │ drop: checkout-to-payment rate
    ▼
order:payment_initiated
    │ drop: payment success rate
    ▼
order:payment_completed
    │ drop: payment-to-acceptance rate
    ▼
order:accepted
    │ drop: acceptance-to-delivery rate
    ▼
order:delivered
```

**Target conversion rates:**

| Step                         | Current | Target | Benchmark            |
| ---------------------------- | ------- | ------ | -------------------- |
| Search → Product view        | 65%     | 75%    | Zepto: 72%           |
| Product view → Add to cart   | 22%     | 30%    | Blinkit: 28%         |
| Add to cart → Checkout start | 45%     | 55%    | Instamart: 50%       |
| Checkout start → Payment     | 80%     | 88%    | Swiggy: 85%          |
| Payment success rate         | 92%     | 96%    | Industry: 94%        |
| Acceptance → Delivered       | 95%     | 98%    | Target: < 2% failure |

### Support Funnel

```
ticket_created
    │ drop: auto-resolve rate
    ▼
voice_ai_handled (resolved) ──► terminal
    │ (escalated)
    ▼
agent_assigned
    │
    ▼
ticket_resolved
```

**Target:**

- Voice AI auto-resolve: 80%+
- Agent resolution within SLA: 95%+
- CSAT score: 4.2+ / 5.0

### Rider Funnel

```
dispatch:offer_sent
    │ drop: offer acceptance rate
    ▼
dispatch:offer_accepted
    │ drop: store pickup completion
    ▼
order:out_for_delivery
    │ drop: delivery success rate
    ▼
order:delivered
```

**Target:**

- Offer acceptance rate: > 85%
- Delivery success rate: > 98%
- Avg delivery time: < 10 min (p95)

---

## Dashboards

### Operations Dashboard (Real-Time)

| Panel                          | Refresh | Source                       | Audience       |
| ------------------------------ | ------- | ---------------------------- | -------------- |
| Live order volume              | 10s     | ScyllaDB materialized view | Ops team       |
| SLA breach rate (current hour) | 10s     | ScyllaDB                   | Ops team       |
| Rider utilisation              | 30s     | ScyllaDB + Redis           | Fleet manager  |
| Store health scores            | 60s     | ScyllaDB                   | Store managers |
| Surge zones                    | 10s     | Redis (dispatch signals)     | Ops team       |
| Picker/Packer throughput       | 30s     | ScyllaDB                   | Store managers |

### Business Dashboard (Daily)

| Panel                         | Refresh | Source                  | Audience   |
| ----------------------------- | ------- | ----------------------- | ---------- |
| GMV (today, WoW, MoM)         | 1h      | ScyllaDB aggregated   | Management |
| Orders per store (daily)      | 1h      | ScyllaDB              | Management |
| AOV trend                     | 1h      | ScyllaDB              | Product    |
| Customer acquisition cost     | 1d      | PostgreSQL + ScyllaDB | Growth     |
| Retention cohorts (D1/D7/D30) | 1d      | ScyllaDB              | Growth     |
| Refund rate                   | 1h      | ScyllaDB              | Finance    |
| Ad revenue / impressions      | 1h      | ScyllaDB              | Ad sales   |

### Product Dashboard

| Panel                         | Refresh   | Source               | Audience     |
| ----------------------------- | --------- | -------------------- | ------------ |
| Funnel conversion (daily)     | 1h        | ScyllaDB           | Product      |
| Feature adoption (weekly)     | 1d        | ScyllaDB           | Product      |
| Search null rate (no results) | 1h        | ScyllaDB           | Search team  |
| Category penetration          | 1d        | ScyllaDB           | Catalog team |
| Experiment results            | Real-time | ScyllaDB + A/B API | Product      |

---

## Analytics Implementation Per App

| App                    | `@faltu/analytics` Import   | Key Events to Track                                          |
| ---------------------- | --------------------------- | ------------------------------------------------------------ |
| buyer-app              | `src/hooks/useAnalytics.ts` | Full order funnel, catalog browsing, search, ads, promotions |
| delivery-app           | `src/hooks/useAnalytics.ts` | Dispatch offers, delivery completion, rider status changes, voice guidance (TTS) |
| picker-packer-app      | `src/hooks/useAnalytics.ts` | Picking start/complete, shortages, pack completion, handoff, voice commands       |
| kitchen-app            | `src/hooks/useAnalytics.ts` | Prep start/complete, SLA breaches, station bottlenecks, voice commands            |
| support-agent-app      | `src/hooks/useAnalytics.ts` | Ticket resolution, agent copilot usage, refund actions       |
| manager-app            | `src/hooks/useAnalytics.ts` | Dashboard views, team actions, inventory corrections         |
| admin-app              | `src/hooks/useAnalytics.ts` | System config changes, dispatch overrides, fraud actions     |
| partner-app | `src/hooks/useAnalytics.ts` | Order acceptance, menu changes, promo campaigns              |
| dark-store-app         | —                          | Archived — functionality split into picker-packer-app + kitchen-app |

---

## Event Quality Checks

Every PR that adds or modifies analytics events must pass:

1. **Schema validation** — Event properties match Zod schema in `@faltu/analytics/schemas`
2. **PII audit** — No phone, email, address, or name in event properties
3. **Not too many events** — No more than 50 tracked events per app per session (prevents analytics bloat)
4. **Funnel completeness** — New flows must have start + complete + failure events
5. **Property naming** — All properties are `snake_case` and match the catalog

---

## BI & Reporting Tool

| Tool | Stage | Rationale |
|---|---|---|
| Grafana (existing ops + business dashboards) | Stage 1 | Already deployed for ops monitoring. Add business panels (GMV, AOV, funnel). Single pane of glass. |
| Metabase or Superset | Stage 2 | Self-service SQL queries for business teams. Connect to ScyllaDB + S3/Athena. Slower than Grafana for real-time, better for ad-hoc exploration. |
| Looker / Tableau | Stage 3+ | Enterprise BI with governed semantic layer. Only when team > 20 analysts and data consumers demand curated metric definitions. |

**Stage 1:** Grafana dashboards for all three tiers (Operations real-time, Business daily, Product). Metabase evaluated at Stage 2 when ad-hoc analytical queries become the bottleneck.

## Dimensional Model (Stage 2+)

### Fact Tables

| Fact | Grain | Source | Partition |
|---|---|---|---|
| `fct_orders_daily` | 1 row per order per day | ScyllaDB order events → dbt aggregation | `order_date` |
| `fct_payments` | 1 row per transaction | PostgreSQL → CDC → ScyllaDB | `payment_date` |
| `fct_rider_trips` | 1 row per delivery | ScyllaDB rider location + dispatch events | `trip_date` |
| `fct_inventory_movements` | 1 row per stock event | PostgreSQL inventory_ledger | `event_date` |

### Dimension Tables

| Dimension | Source | SCD Type | Notes |
|---|---|---|---|
| `dim_stores` | PostgreSQL → daily snapshot | Type 2 | Store attributes, type, location, partner |
| `dim_products` | PostgreSQL → daily snapshot | Type 1 | Product name, category, brand |
| `dim_riders` | PostgreSQL → daily snapshot | Type 2 | Rider attributes, onboarding date, zone |
| `dim_customers` | PostgreSQL → daily snapshot | Type 2 | Customer tier, city, acquisition channel (no PII) |
| `dim_time` | Generated | Static | Date, week, month, quarter, year — pre-computed for 10 years |

## Analytics SLOs

| Metric | Target | Measurement | Alert |
|---|---|---|---|
| Dashboard load time (p95) | < 5s | Grafana performance monitoring | P3 if > 10s |
| Event ingestion latency (p99) | < 10s end-to-end | App → SDK → Ingestion Service → ScyllaDB | P2 if > 30s |
| Data freshness (business dashboards) | < 1h stale | Last event timestamp in ScyllaDB aggregation | P2 if > 2h |
| Data completeness | > 99.5% of expected events captured | Row count vs. expected from order volume | P2 if < 99% |
| S3 cold storage write SLA | < 24h from event time | S3 object metadata age vs event timestamp | P3 if > 48h |

## Self-Service Analytics

| Tier | Access | Tool | Datasets |
|---|---|---|---|
| **Read-only dashboards** | All teams | Grafana | Pre-built operational + business dashboards |
| **SQL query access** | Eng + data analysts | Metabase (Stage 2) | ScyllaDB hot + S3/Athena cold — read-only |
| **Custom analysis** | Data team + invited | Notebooks (Jupyter, Hex) | Full dataset including PII-scrubbed production |
| **Data export** | Partner teams | CSV/Parquet export from Metabase | Aggregated, non-PII datasets only |

Access requests require manager approval. All SQL queries are logged with `query_id` and `analyst_id` for audit.

## Data Governance Principles

| Domain | Data Owner | Classification | Retention |
|---|---|---|---|
| Order & Payment | Finance Lead | Confidential | 7 years (regulatory) |
| Rider & User | Privacy Lead | Restricted (PII) | Per DPDP Act / GDPR requirements |
| Store & Partner | Operations Lead | Internal | Indefinite (aggregated) |
| Product & Catalog | Product Lead | Public | Indefinite |
| Analytics Events | Data Lead | Internal (anonymized) | 30d hot (ScyllaDB), 7yr cold (S3) |

### Data Retention Tiers

| Tier | Examples | Hot Storage | Cold Storage | Deletion SLA |
|---|---|---|---|---|
| **Transactional** | Orders, Transactions, Payouts | PostgreSQL (indefinite) | S3 Parquet (7yr) | No deletion (financial record) |
| **Operational** | Rider location, picker state | ScyllaDB (30d TTL) | S3 Parquet (90d) | After cold retention expires |
| **Analytical** | Analytics events | ScyllaDB (30d TTL) | S3 Parquet (7yr) | After cold retention expires |
| **Debug** | Service logs, error traces | OpenSearch (30d) | S3 (90d) | After cold retention expires |
| **Transient** | Cart, session, cache | Redis (TTL-based) | None | On TTL expiry |

### Data Lineage

- **Request-level:** `X-Correlation-ID` + `trace_id` links every event to its source HTTP request
- **Analytics-level:** Every analytics event carries `source_service`, `source_table` (if CDC), `transformation_version` tags
- **dbt-level:** dbt `docs.generate()` produces lineage graph (Stage 2)
- **Manual:** Critical dashboards document data source + transformation in panel description

### PII & DPDP Act Compliance

| Requirement | Implementation |
|---|---|
| Data subject request (access) | Admin API: `GET /v1/admin/users/:id/data` — returns all PII across services (7d SLA) |
| Right to erasure | Anonymize user rows, delete analytics events with PII, preserve order records without PII (30d SLA) |
| Data portability | Export user data as JSON (30d SLA) |
| Consent records | Stored in `consent_log` table with timestamp + scope + version |
| Breach notification | Automated via P0 incident workflow + DPDP Act 72h notification requirement
