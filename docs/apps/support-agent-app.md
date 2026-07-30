# Support Agent App

**Last Updated:** 2026-07-25
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Vite UI in `apps/support-web`; Expo shell in `apps/support-mobile`.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Web (React) — support agents work from desktop. Multi-ticket workflows, KB integration, and call-center
tooling are web-native.

Dedicated app for customer support agents handling inquiries, order issues, refunds, and escalation for all WerOne roles
(buyers, riders, partners, pickers). Split from the monolithic admin-app to give support agents a focused interface with
AI-assisted reply tools and performance tracking.

**Cross-cutting references:** [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) ·
[SECURITY.md](../SECURITY.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

---

**Build phase:** Phase 1 (MVP) — core ticket queue, order lookup, manual refund console. Phase 2 adds AI-assisted replies, auto-refund thresholds, image classification, returns automation, performance dashboards. Phase 5 adds agentic experimentation pipeline for support flow optimization.

## Architecture

| Aspect          | Choice                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| Package         | `apps/support-agent-app`                                                                               |
| Platform        | Web (React)                                                                                            |
| Framework       | React (Vite + React Router)                                                                            |
| Navigation      | React Router (layout routes + ticket queue + detail split pane)                                        |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                         |
| Real-time       | Native WebSocket (browser API) for live ticket updates                                                 |
| Auth            | BFF session cookie — API Gateway terminates OAuth, role: `support_agent`                               |
| Crash Reporting | Sentry (`@sentry/react`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                             |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)               |
| Experiments     | `useExperiment('exp_id')` — see [AB_TESTING.md](../AB_TESTING.md)                                      |
| i18n            | `src/i18n/{locale}.json` — 4 locales (en, hi, bn, ta)                                                  |
| API Version     | `Accept-Version: 2026-07-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                           |
| Key Packages    | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@tanstack/react-table`, `react-hook-form`, `@sentry/react` |

---

## Performance Budgets

| Metric                          | Target (p95) | Measurement               |
| ------------------------------- | ------------ | ------------------------- |
| Cold start                      | < 2.0s       | Lighthouse CI             |
| Ticket queue load (100 tickets) | < 1.0s       | TanStack Query timing     |
| Ticket detail load              | < 500ms      | TanStack Query timing     |
| AI reply suggestion generation  | < 1.0s       | Support AI Service timing |
| Image classification inference  | < 2.0s       | VLM inference latency     |
| Refund processing               | < 800ms      | Finance Service timing    |
| JS bundle size                  | < 10MB       | Vite bundle analyzer      |

### Image Loading Strategy

- Standard HTML `<img>` with `loading="lazy"` for below-fold images
- `loading="eager"` for hero/avatar images (above fold)
- Responsive images via `srcSet` + `sizes` for product/catalog images
- CDN image transforms (width, quality, format=webp) for user-uploaded content

---

## Key Screens

| Screen         | Route                 | LEE States                                                                               | Analytics                                              |
| -------------- | --------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Ticket Queue   | `Queue`               | `WSkeleton` for ticket cards, `WErrorState` on fetch failure, `WEmptyState` "No tickets" | `support:queue_viewed`, `support:ticket_opened`        |
| Ticket Detail  | `Ticket/{ticketId}`   | `WSkeleton` for conversation thread, `WErrorState` on ticket load failure                | `support:ticket_detail_viewed`                         |
| Order Lookup   | `OrderLookup`         | `WSkeleton` for search results, `WEmptyState` "No orders found"                          | `support:order_lookup`                                 |
| User Profile   | `User/{userId}`       | `WSkeleton` for user details, `WErrorState` on user fetch failure                        | `support:user_profile_viewed`                          |
| Refund Console | `Refund/{ticketId}`   | `WSkeleton` for refund form, `WErrorState` on refund processing failure                  | `support:refund_initiated`, `support:refund_completed` |
| Escalation     | `Escalate/{ticketId}` | `WSkeleton` for escalation form, `WErrorState` on escalate failure                       | `support:ticket_escalated`                             |
| Knowledge Base | `KB`                  | `WSkeleton` for search results, `WEmptyState` "No results found"                         | `support:kb_searched`                                  |
| Performance    | `Performance`         | `WSkeleton` for KPI cards, `WErrorState` on metrics failure                              | `support:performance_viewed`                           |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for support-agent LEE matrix.

### Critical LEE Rules

1. **Ticket queue is the primary screen** -- agents watch it all shift. Show `WSkeleton` immediately on mount.
2. **SLA timer must be prominent** -- red background flash at 2 min remaining. Never let SLA breach silently.
3. **Refund console is financial** -- `WSkeleton` while loading, `WErrorState` on all failures. Never show stale data.
4. **AI suggestions are best-effort** -- if AI service fails, fall back to template picker silently. Never block agent
   on AI.
5. **Image classification failure** -- show raw image, let agent decide manually. Never lose Buyer evidence.

---

## Crash Reporting

```typescript
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.VITE_APP_ENV,
  release: process.env.VITE_APP_VERSION,
  tracesSampleRate: 0.2,
});

Sentry.setUser({ id: pseudonymizedAgentId });
```

### Manual Captures

| Scenario                              | Capture Point                    | Severity |
| ------------------------------------- | -------------------------------- | -------- |
| Ticket queue fetch consistently fails | TanStack Query `onError` catch   | error    |
| Refund PATCH fails after retry        | Finance service error            | error    |
| AI reply suggestion returns error     | Support AI Service catch         | warning  |
| Image classification fails            | VLM service call catch           | warning  |
| Voice AI call drops mid-conversation  | Plivo/Twilio callback error       | warning  |
| Proactive outbound trigger misfires   | Outbound logic error             | error    |

### Release Health Targets

- Crash-free session rate: > 99.0%
- Crash-free user rate: > 98.5%
- New issues per release: < 5

---

## Analytics Instrumentation

```typescript
import { analytics } from '@faltu/analytics';

export function useSupportAnalytics() {
  return {
    trackTicketAction: (action: string, ticketId: string) =>
      analytics.track(`support:ticket_${action}`, { ticket_id: ticketId }),
    trackRefund: (action: 'initiated' | 'completed' | 'rejected', amount: number) =>
      analytics.track(`support:refund_${action}`, { amount }),
    trackResolution: (method: 'direct' | 'ai' | 'template' | 'escalated', durationSeconds: number) =>
      analytics.track('support:resolved', { method, duration_seconds: durationSeconds }),
  };
}
```

### Events

| Event                            | Properties                           | Purpose             |
| -------------------------------- | ------------------------------------ | ------------------- |
| `support:queue_viewed`           | `ticket_count`, `highest_severity`   | Queue engagement    |
| `support:ticket_opened`          | `ticket_id`, `category`, `severity`  | Ticket handling     |
| `support:ticket_detail_viewed`   | `ticket_id`                          | Review tracking     |
| `support:order_lookup`           | `query_type` (id/phone/date)         | Lookup usage        |
| `support:user_profile_viewed`    | `user_id`, `role`                    | Profile engagement  |
| `support:refund_initiated`       | `amount`, `type` (partial/full)      | Refund tracking     |
| `support:refund_completed`       | `amount`, `method` (wallet/source)   | Refund completion   |
| `support:ticket_escalated`       | `ticket_id`, `reason`, `target`      | Escalation tracking |
| `support:resolved`               | `method`, `duration_seconds`, `csat` | Resolution tracking |
| `support:kb_searched`            | `query`, `result_count`              | KB usage            |
| `support:ai_suggestion_shown`    | `ticket_id`, `suggestion_count`      | AI adoption         |
| `support:ai_suggestion_accepted` | `ticket_id`                          | AI effectiveness    |
| `support:voice_ai_call`          | `intent`, `resolved` (true/false)    | Voice AI tracking   |
| `support:proactive_outbound`     | `trigger`, `action`                  | Proactive tracking  |
| `support:performance_viewed`     | --                                   | KPI engagement      |

---

## Ticket Lifecycle

```
New ---> Auto-routed by category + severity
            |
        Assigned to agent
            |
        Agent reviews ---> Resolve directly
            |                  |
            |              RESOLVED
            |
        +--> Escalate (if needed)
                  |
              SENIOR_ASSIGNED
                  |
              Senior resolves
                  |
              RESOLVED
```

### Auto-Routing Rules

| Category            | Severity | Route To         | SLA    |
| ------------------- | -------- | ---------------- | ------ |
| Order not delivered | P0       | Senior agent     | 5 min  |
| Wrong item          | P1       | First-line agent | 15 min |
| Refund request      | P2       | First-line agent | 30 min |
| Account issue       | P2       | First-line agent | 30 min |
| Partner payout      | P2       | First-line agent | 2 h    |
| Feature request     | P3       | Triaged          | 24 h   |
| General inquiry     | P3       | Chatbot -> agent | 4 h    |

---

## App-Specific Patterns

### Voice AI Agent

Zomato Nugget / Grab AI pattern for voice-first customer support:

- Auto-resolve 80%+ of calls via voice AI (target: 85% as Nugget achieved)
- Handle: order status, delivery delays, refunds, rider coordination
- Customer speaks in native language -> AI resolves or escalates
- Seamless handoff to human agent with full conversation context
- Integration with Plivo voice API (primary) + Twilio (failover) + Gemini
- Pre-approved refund authority for common issues (under Rs 500)

### Image Classification for Complaints

- Customer uploads photo of damaged/spoiled item -> AI classifies issue type
- Pre-fills resolution: damaged -> replace, rotten -> refund + coupon
- OCR extracts product name, MRP, expiry date from photo
- Reduces handling time from 5 min to 30s per complaint

### Proactive Outbound AI

Don't wait for Buyer to complain -- AI acts first:

- Detects delayed order -> proactively calls/notifies: "Your order is 8 min late due to rain. Rs 20 coupon added."
- Detects rider stalled -> "Your rider is stuck in traffic. ETA updated to 5 extra minutes."
- Detects substitution needed -> AI calls Buyer before packer completes
- All actions logged as ticket events for OrderEvent audit trail

### Agent Copilot

Real-time AI assistant during live chat:

- Suggested replies based on ticket context and policy
- Similar past tickets: "This issue matches ticket #4521 -- resolution: refund + Rs 50 coupon"
- Policy snippets: "Refund policy: damaged items under Rs 500 auto-approved"
- Sentiment indicator: Buyer sentiment score updates in real time during conversation

### Multilingual AI

- Agent writes in English -> AI translates to Buyer's preferred language
- Translation lives outside the agent graph (Swiggy DE Bot pattern)
- Supported: Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Tamil, Telugu, Punjabi, Urdu, Arabic, Nepali
- Business-critical terms preserved untranslated (order ID, refund amount)

### AI-Assisted Reply

- Suggested replies generated by Support AI Service based on ticket context
- Agent reviews, edits if needed, then sends
- Reply templates for common scenarios: refund confirmation, delivery delay, substitution notification
- Language detection + auto-translate for cross-language tickets

### Order Context Card

Every ticket embeds a collapsed order card showing:

- Order ID, status, total, items
- Timeline: placed -> accepted -> picked -> delivered
- Rider name + phone
- Partner store name + phone
- GPS location at each status transition

### Refund Console

| Field  | Options                                                 |
| ------ | ------------------------------------------------------- |
| Type   | Partial (item-level) / Full                             |
| Reason | Wrong item, missing item, damaged, late delivery, other |
| Amount | Auto-calculated from affected items                     |
| Method | Original payment method / wallet credit                 |
| Note   | Required for OrderEvent audit trail                     |

- Refund > Rs 500 flagged for supervisor approval
- All refunds logged to Finance Service via `POST /v1/finance/refund`

### Escalation

- One-tap escalate with mandatory reason field
- Escalation target: senior agent (category-based) or ops manager (P0)
- Escalated ticket appears in manager-app queue
- Auto-escalation: if SLA breaches by 2x, ticket auto-escalates to manager

### In-App Evidence Upload

- Customer uploads photo/video directly in chat thread
- Auto-OCR on images: extract product name, batch, expiry date
- No email fallback needed -- app handles upload natively
- Addresses Reddit complaint: "Zepto app crashes when uploading evidence"

### IVM/RQC Visual Quality Check Integration

Blinkit-level return-to-origin (RTO) prevention via Intelligent Visual Matching / Returnable QC:

- Rider captures photo of item + packaging at handoff -> AI scores visual quality 0-100
- Score < 70: auto-triggers return, refund issued before rider leaves pickup point
- Score 70-85: agent reviews photo within 5s -> approve or reject
- Score > 85: auto-confirm delivery
- Reduces RTO from 12% to < 3% (industry benchmark from Blinkit/Zepto trials)
- All RQC images stored as evidence for FSSAI audit

### FSSAI Compliance Ticket Flow

Support tripwire for regulatory compliance:

- Any complaint mentioning "expired", "spoiled", "foreign object" -> auto-tagged `FSSAI_REQUIRED`
- Evidence photo auto-uploaded to compliance archive
- Agent must complete FSSAI incident form before resolving ticket:
  - Product batch/lot number
  - Expiry date from photo OCR
  - Confirm photo stored in immutable audit log
- Auto-report to FSSAI portal for P0 food safety incidents
- Dark pattern alert: "Item expiry was within 24h of delivery -- quality check gap detected"

### Guest / Unauthenticated Returns Flow

Voyager-style no-login returns for walk-in customers:

- "Return without account" flow: enter phone -> OTP -> initiate return
- No app install required -- works via mobile web
- Agent sees full order context via phone lookup
- Return QR generated for in-store drop-off
- Reduces friction: "I don't have the app" -> 30s resolution

### One-Tap Quick Resolutions

Pre-configured resolution buttons for common issues:

- "Missing item -> refund item + Rs 20 coupon"
- "Damaged -> replace + Rs 50 coupon"
- "Late > 10 min -> Rs 20 coupon"
- "Wrong item -> refund + free replacement"
- Reduces average resolution time from 5 min to 30s

### Sentiment & Hotspot Dashboard

- Real-time sentiment tracking across all active tickets
- Emerging issue detection: "Orders from Store B are generating 3x more complaints than average"
- Hotspot heatmap: complaints clustered by store zone, product category, time of day

### Conversation Thread

- Chronological timeline of all messages (Buyer + agent)
- Agent messages are outbound (FCM/SMS/email depending on Buyer preference)
- Internal notes: visible to agents only (prefixed with `[INTERNAL]`)
- Message status: sent / delivered / read

### AI-Assisted Resolution (Phase 2 — Industry trend: 55-70% of tickets resolved autonomously)
- AI triage: incoming ticket auto-classified by intent (refund, order-lookup, complaint, delivery issue) → routed to correct queue
- AI co-pilot mode: side panel showing relevant policies, past interactions, suggested replies grounded in order data
- One-click autonomous resolution: AI can process refunds, update orders, generate return labels without agent intervention
- Agentic AI threshold: tickets below ₹300 auto-refunded by AI. Above ₹300 AI recommends → agent approves with one click
- "Minimal AI" pattern: $0.99/resolution cost, plain-language policy updates by non-technical team

### Ticket Queue & SLA Management (Phase 1)
- Real-time queue with intent classification badges: refund, delivery issue, order query, fraud report
- SLA countdown per ticket: colour-coded (green >60%, yellow 30-60%, red <30%). Red flash at 2 min remaining.
- Smart queue assignment: round-robin with skill-based routing (language, escalation-trained, refund authority)
- Bulk actions: select multiple tickets → batch refund, batch reassign, batch close with reason
- Queue performance: tickets/hour, avg resolution time, SLA compliance %, CSAT score — per agent and team

### Order & Rider Lookup (Phase 1)
- Deep order lookup: order timeline, payment status, rider GPS trail, picker notes, packer QC results
- Rider lookup: rider profile, earnings, dispatch history, current location, contact
- Partner/store lookup: store health score, recent orders, fill rate, active staff
- All data read-only — support agent never mutates order state directly (all mutations go through Order Service)

### Refund & Returns Console (Phase 2)
- One-click refund with AI validation: is order eligible? fraud risk check passed? previous refunds?
- Progressive refund: full refund, partial refund (per-item), compensation coupon, Z-Coin credit
- Returns automation: AI generates return label, schedules rider pickup within 10 min, tracks resolution
- Auto-refund below ₹300 (no human review). Above ₹300: AI recommends → agent approves.

### Quality Assurance & Image Classification (Phase 2)
- Claim intake: buyer uploads photo of damaged/expired/wrong item → Image Validation Module (VLM) classifies claim type
- Auto-approve for low-AOV items (≤₹300) with high confidence score
- Return pickup: Reverse Quality Check (RQC) compares DE photo vs buyer claim photo
- Match → accept return; Ambiguous → escalate to agent; No match → nudge DE with specific instruction
- 10-minute return/exchange: rider arrives within ~10 min to swap item or collect for refund (Blinkit/Zepto pattern)

### Performance Dashboard (Phase 2)
- Per-agent KPIs: tickets resolved, avg resolution time, CSAT score, SLA compliance %, first-response time
- Team leaderboard: gamified ranking across agents with daily/weekly/monthly views
- AI effectiveness: % of tickets resolved by AI, AI escalation rate, AI suggestion acceptance rate
- Cost per resolution: tracking support cost efficiency at agent and team level

---

## Security

| Layer               | Implementation                                                            | Reference                                         |
| ------------------- | ------------------------------------------------------------------------- | ------------------------------------------------- |
| Auth                | BFF session cookie (API Gateway terminates OAuth)                         | [SECURITY.md](../SECURITY.md#authentication)      |
| RBAC                | `support_agent` role -- scoped to ticket queue                            | [SECURITY.md](../SECURITY.md#authorization)       |
| PII masking         | Phone/email/address visible to agent but stripped from Sentry + analytics | [SECURITY.md](../SECURITY.md#pii-handling-rules)  |
| Input validation    | Zod schemas on refund/escalation PATCH endpoints                          | [SECURITY.md](../SECURITY.md#api-security)        |
| Rate limiting       | 30 req/s per agent                                                        | [SECURITY.md](../SECURITY.md#rate-limiting)       |
| Audit log           | All refunds, escalations, and resolution actions logged                   | [SECURITY.md](../SECURITY.md#audit-logging)       |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

- Contrast ratio 4.5:1 -- agents work long shifts in varied lighting
- Touch targets 44x44px minimum
- Screen reader: `accessibilityLabel` on all ticket actions, SLA timer announcements
- Focus management: auto-focus on new ticket in queue
- Colour-coded severity badges have text labels (not colour-only)

### Keyboard Navigation

- All interactive elements must be reachable via Tab
- Modals trap focus while open; Tab/Shift+Tab cycles within the modal
- Esc closes overlays, dialogs, and side panels
- Arrow keys navigate table rows and ticket queue items
- Custom shortcuts documented per-screen (e.g. `Q` for Queue, `K` for KB)
- WCAG 2.1 AA requirement — full keyboard operability without mouse

---

## Notifications

| Trigger                      | Channel      | Display                         | Analytics                    |
| ---------------------------- | ------------ | ------------------------------- | ---------------------------- |
| New ticket assigned          | FCM + in-app | Ticket card with priority badge | `support:ticket_opened`      |
| SLA warning                  | In-app       | "SLA breach in 5 min" banner    | --                           |
| Customer replied             | In-app       | Reply indicator on ticket       | --                           |
| Escalation received          | In-app       | "Escalated from [Agent]" alert  | `support:ticket_escalated`   |
| Auto-escalation (SLA breach) | FCM + in-app | Red urgent ticket card          | --                           |
| Refund approved              | In-app       | Confirmation with amount        | `support:refund_completed`   |
| Voice AI resolved            | Auto         | Ticket closed with AI summary   | `support:resolved`           |
| Proactive outbound           | FCM + voice  | "Your order is delayed"         | `support:proactive_outbound` |
| Sentiment alert              | In-app       | "Customer sentiment dropping"   | --                           |

### Permission Flow

1. First login: request notification + sound permissions
2. SLA breach alerts require notification access
3. Permission denied: retry prompt on first ticket assigned

---

## Testing

### Unit Tests

| Target                                   | Coverage | Tool |
| ---------------------------------------- | -------- | ---- |
| Ticket auto-routing rules                | 100%     | Jest |
| Refund console (partial/full/over-limit) | > 90%    | Jest |
| Escalation state machine                 | 100%     | Jest |
| Image classification accuracy            | > 90%    | Jest |
| AI reply suggestion relevance            | > 85%    | Jest |
| Proactive outbound trigger logic         | > 90%    | Jest |

### Integration Tests

| Scenario                                                     | Infrastructure       | Tool |
| ------------------------------------------------------------ | -------------------- | ---- |
| Ticket onSnapshot -> Queue sort/filter                       | Firebase Emulator    | Jest |
| Refund PATCH -> Finance Service -> Audit log                 | Mock Finance Service | Jest |
| Image upload -> OCR -> Classification -> Pre-fill resolution | Mock VLM             | Jest |
| Escalation -> Manager-app notification                       | WebSocket mock       | Jest |
| Voice AI call -> Intent detection -> Resolution              | Mock Plivo/Twilio + Gemini | Jest |

### PACT Contract Tests

| Provider        | Endpoint                  | Contract               |
| --------------- | ------------------------- | ---------------------- |
| Support Service | `GET /v1/support/tickets` | `support-tickets.json` |
| Finance Service | `POST /v1/finance/refund` | `support-refund.json`  |
| User Service    | `GET /v1/users/{id}`      | `support-user.json`    |

### E2E Journeys

| #   | Journey                                                                                | Tool               |
| --- | -------------------------------------------------------------------------------------- | ------------------ |
| 1   | New ticket arrives -> Agent opens -> Reviews order context -> Resolves with refund     | Playwright         |
| 2   | Ticket escalation -> Escalation received by senior -> Senior resolves                  | Playwright         |
| 3   | Image upload -> AI classifies -> Pre-fills resolution -> Agent confirms                | Playwright         |
| 4   | AI suggestion shown -> Agent edits -> Sends -> Resolved                                | Playwright         |
| 5   | Proactive outbound triggers -> Call placed -> Customer responds -> Ticket auto-updates | Playwright + mock  |
| 6   | FSSAI complaint -> Evidence upload -> Compliance form -> Report generated              | Playwright         |
| 7   | SLA breach -> Auto-escalation -> Manager receives escalated ticket                     | Playwright         |
| 8   | Guest return flow -> Phone OTP -> Order lookup -> Refund initiated                     | Playwright         |

---

## Build

```bash
# Development
pnpm eco dev support

# Type-check
pnpm eco typecheck support

# Test
pnpm eco test support

# Production build
pnpm eco build support

# E2E
pnpm eco e2e --app support
```

### CI/CD Gates

| Gate               | When                   | Command                      | Blocking       |
| ------------------ | ---------------------- | ---------------------------- | -------------- |
| Unit + Integration | Every commit           | `pnpm eco test support`      | Yes            |
| PACT contracts     | Every PR on API change | `pnpm eco test:pact support` | Yes            |
| E2E                | Every release          | `pnpm eco e2e --app support` | Yes            |
| Bundle size        | Every release          | Vite bundle analyzer         | Warning > 12MB |

**Env vars:** See [ENV.md](../ENV.md). `EXPO_PUBLIC_DEMO_TICKET_ID` for dev mode.
