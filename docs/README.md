# Documentation Index

**Last Updated:** 2026-12-29
**Status:** Implemented

This status applies to the index. See [implementation status](IMPLEMENTATION_STATUS.md) for individual features.

> **For project overview and quick start, start with [`../README.md`](../README.md).**
> **Product boundary:** restaurant food delivery and grocery / quick commerce only. Research and proposals for other verticals are not Faltu product scope.
> **Documentation is a first-class engineering artifact** — see [standards/documentation-excellence.md](standards/documentation-excellence.md).
> **Current application portfolio decision:** [APP_PORTFOLIO.md](APP_PORTFOLIO.md) — Swiggy public-pattern comparison and the retained/removed Faltu client map.
> **Latest documentation reconciliation:** [audit/DOCUMENTATION_RECONCILIATION_2026-11-23.md](audit/DOCUMENTATION_RECONCILIATION_2026-11-23.md) — source-only cleanup, exact-head verification limits and residual issues. [2026-11-17 audit](audit/DOCUMENTATION_AUDIT_2026-11-17.md) remains a historical snapshot.
> **Backup evidence handling:** [BACKUP_RESTORE.md](BACKUP_RESTORE.md) now documents the optional uploaded-file archive and the remaining Redis metadata/production storage gaps.
> **Earlier reconciliation:** [2026-11-13](audit/ECOSYSTEM_DOCUMENTATION_RECONCILIATION_2026-11-13.md) · [2026-08-14](audit/documentation-gap-analysis-2026-08-14.md) · [2026-07-25](audit/documentation-gap-analysis-2026-07-25.md). Earlier audits are evidence for their recorded revisions, not current-status ledgers.

### Truth hierarchy (read this first)

| Priority | Authority | Use for |
| --- | --- | --- |
| 1 | Current source, mounted handlers, Prisma schema/migrations, app entry points and configuration | What code actually does; verify behavior with exact-head executed tests |
| 2 | [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) · [APP_PORTFOLIO.md](APP_PORTFOLIO.md) | Code-reconciled capability status and current app portfolio |
| 3 | [API.md](API.md) · [openapi.yml](openapi.yml) · [API_CONTRACT_MATRIX.md](API_CONTRACT_MATRIX.md) | Published HTTP contract, verified against actual mounts |
| 4 | [BACKEND_CANONICAL.md](BACKEND_CANONICAL.md) | Backend composition and module boundaries |
| 5 | [ARCHITECTURE.md](ARCHITECTURE.md) · [adr/](adr/) · [ROADMAP.md](ROADMAP.md) | Design intent and recorded decisions; targets need current code confirmation |
| 6 | [2026-11-23 release verification gates](audit/RELEASE_VERIFICATION_GATES_2026-11-23.md) · [2026-11-23 docs reconciliation](audit/DOCUMENTATION_RECONCILIATION_2026-11-23.md) | Dated evidence and current known blockers on explicitly recorded revisions |
| 7 | [Earlier architecture review](audit/architecture-review-2026-11-16-fourth-pass.md) · [earlier ecosystem reconciliation](audit/ECOSYSTEM_DOCUMENTATION_RECONCILIATION_2026-11-13.md) | Historical snapshots only |

Earlier architecture reviews and execution reports are historical snapshots. Read their reviewed SHA/date before reusing findings.

If two documents disagree about **live** behavior, inspect current code and runtime wiring first; then use IMPLEMENTATION_STATUS.md for source-reconciled capability status and API.md + openapi.yml + API_CONTRACT_MATRIX.md for the HTTP contract. A dated audit is evidence only for its reviewed commit and timestamp. A merged PR, authored test, CI workflow definition or zero-step workflow failure is not proof of a passing test or production behavior.

---

## Browse by intent

| Bucket | Start here |
| --- | --- |
| **Food and Grocery** | [Compare the two services](ECOSYSTEM_SERVICES.md) · [Buyer journeys](PRD.md#4-buyer-journeys) · [Order diagram](ARCHITECTURE.md#81-order-lifecycle) · [Checkout test results](ECOSYSTEM_SERVICES.md#local-checkout-findings) |
| **Stage 1 Live** | [STAGE1_READING_LIST](STAGE1_READING_LIST.md) · [STAGE1_CHECKLIST](STAGE1_CHECKLIST.md) · [STAGE2_CHECKLIST](STAGE2_CHECKLIST.md) · [PROTOTYPES](PROTOTYPES.md) · [ONBOARDING](ONBOARDING.md) · [API](API.md) · [BACKEND_CANONICAL](BACKEND_CANONICAL.md) · [MONOREPO](MONOREPO.md) · [TEST_CATALOG](TEST_CATALOG.md) |
| **Operate** | [ON_CALL](ON_CALL.md) · [RUNBOOK](RUNBOOK.md) · [OBSERVABILITY](OBSERVABILITY.md) · [TROUBLESHOOTING](TROUBLESHOOTING.md) · [BACKUP_RESTORE](BACKUP_RESTORE.md) · [RELEASE_PROCESS](RELEASE_PROCESS.md) · [CI_CD_ARCHITECTURE](CI_CD_ARCHITECTURE.md) |
| **Secure** | [AUTHENTICATION](AUTHENTICATION.md) · [AUTHORIZATION](AUTHORIZATION.md) · [SECURITY](SECURITY.md) · [PRIVACY](PRIVACY.md) · [COMPLIANCE_MATRIX](COMPLIANCE_MATRIX.md) · [SECRETS_MANAGEMENT](SECRETS_MANAGEMENT.md) |
| **Planned product/domain** | Domain deep-dives below · [apps/](apps/) · [ROADMAP](ROADMAP.md) |
| **Research & audit** | [research/](research/) · [audit/](audit/) |

---

## Quick Navigation

| Role | Start Here |
| --- | --- |
| **New engineer** | [`STAGE1_READING_LIST.md`](STAGE1_READING_LIST.md) → [`ONBOARDING.md`](ONBOARDING.md) → [`API.md`](API.md) → [`CONTRIBUTING.md`](CONTRIBUTING.md) |
| **Product manager** | [Food and Grocery](ECOSYSTEM_SERVICES.md) → [`PRD.md`](PRD.md) → [`ROADMAP.md`](ROADMAP.md) → [`research/`](research/) |
| **Architect** | [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) → [`ARCHITECTURE.md`](ARCHITECTURE.md) → [`DECISIONS.md`](DECISIONS.md) → [`adr/`](adr/) → [`CONTEXT.md`](CONTEXT.md) |
| **Operator / SRE** | [`ON_CALL.md`](ON_CALL.md) → [`OBSERVABILITY.md`](OBSERVABILITY.md) → [`RUNBOOK.md`](RUNBOOK.md) → [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) → [`INCIDENT_MANAGEMENT.md`](INCIDENT_MANAGEMENT.md) → [`BACKUP_RESTORE.md`](BACKUP_RESTORE.md) |
| **Security** | [`AUTHENTICATION.md`](AUTHENTICATION.md) → [`AUTHORIZATION.md`](AUTHORIZATION.md) → [`SECURITY.md`](SECURITY.md) → [`COMPLIANCE_MATRIX.md`](COMPLIANCE_MATRIX.md) |
| **Mobile developer** | [`apps/APP_ARCHITECTURE.md`](apps/APP_ARCHITECTURE.md) → [`apps/APP_INTERNALS.md`](apps/APP_INTERNALS.md) → [`dark-store/SPEC.md`](dark-store/SPEC.md) for the partner console |
| **Backend developer** | [`BACKEND_CANONICAL.md`](BACKEND_CANONICAL.md) → [`modules/`](modules/) → [`API.md`](API.md) → [`DATA_MIGRATION.md`](DATA_MIGRATION.md) → [`standards/SWIGGY_BACKEND_PATTERNS.md`](standards/SWIGGY_BACKEND_PATTERNS.md) → [`TEST_CATALOG.md`](TEST_CATALOG.md) |
| **Technical writer** | [`standards/`](standards/) → [`NAMING.md`](NAMING.md) → [`API.md`](API.md) → this index |

---

## Document Catalog

### Standards

| Document | Purpose |
| --- | --- |
| [`standards/README.md`](standards/README.md) | Standards index |
| [`standards/documentation-excellence.md`](standards/documentation-excellence.md) | **Enterprise documentation excellence framework** |
| [`standards/documentation-quality.md`](standards/documentation-quality.md) | Author/reviewer checklist |
| [`standards/api-documentation.md`](standards/api-documentation.md) | Public API documentation standard |
| [`standards/module-documentation.md`](standards/module-documentation.md) | Module documentation excellence framework |
| [`standards/SWIGGY_BACKEND_PATTERNS.md`](standards/SWIGGY_BACKEND_PATTERNS.md) | Public Swiggy backend patterns and Faltu-sized architecture adaptations |
| [`standards/AI_AGENT_OPERATIONS.md`](standards/AI_AGENT_OPERATIONS.md) | Agent routing, execution and verification boundaries |
| [`standards/OPENCODE_AGENT_TEAM.md`](standards/OPENCODE_AGENT_TEAM.md) | OpenCode role ownership and permission-governance model |
| [`audit/AGENT_INSTRUCTIONS_AUDIT_2026-11-14.md`](audit/AGENT_INSTRUCTIONS_AUDIT_2026-11-14.md) | Agent-instruction audit, remediation and verification limits |
| [`audit/AGENT_OWNERSHIP_REMEDIATION_2026-11-14.md`](audit/AGENT_OWNERSHIP_REMEDIATION_2026-11-14.md) | Agent inventory, domain ownership, permission fixes and remaining approval gates |
| [`NAMING.md`](NAMING.md) | Faltu vs `@faltu/*` naming |
| [`GOVERNANCE.md`](GOVERNANCE.md) | Decision rights, CoC, disclosure |

### Modules (Stage 1 packages)

| Document | Purpose |
| --- | --- |
| [`modules/README.md`](modules/README.md) | **Module map** + composition rules + how to add modules |
| [`standards/module-documentation.md`](standards/module-documentation.md) | Faltu module doc standard (monolith-first) |
| [`modules/order.md`](modules/order.md) | `@faltu/modules/order` → `/orders` |
| [`modules/payment.md`](modules/payment.md) | `@faltu/modules/payment` → `/payments` |
| [`modules/inventory.md`](modules/inventory.md) | `@faltu/modules/inventory` → `/inventory` |
| [`modules/notification.md`](modules/notification.md) | `@faltu/modules/notification` → `/notifications` |
| [`modules/dispatch.md`](modules/dispatch.md) | `@faltu/modules/dispatch` → `/dispatch` |
| [`modules/catalog.md`](modules/catalog.md) | `@faltu/modules/catalog` → `/stores`, `/catalog/search` |
| [`modules/cart.md`](modules/cart.md) | `@faltu/modules/cart` → `/cart` |
| [`modules/utils.md`](modules/utils.md) | `@faltu/utils` subpaths |
| [`modules/db.md`](modules/db.md) | `@faltu/db` Prisma |
| [`modules/types.md`](modules/types.md) | `@faltu/types` OrderStatus + paisa |
| [`modules/config.md`](modules/config.md) | `@faltu/modules/config` → `/config` flags, cities, serviceability |
| [`modules/eta.md`](modules/eta.md) | `@faltu/modules/eta` — Valhalla/straight-line travel-time provider |

### Architecture & Design

| Document | Purpose |
| --- | --- |
| [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) | **Live vs planned** bridge to the codebase |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | System architecture (Partial — verify against implementation status) |
| [`BACKEND_CANONICAL.md`](BACKEND_CANONICAL.md) | Stage 1 backend layout and mounts |
| [`MONOREPO.md`](MONOREPO.md) | Workspace packages, exports, verify commands |
| [`DECISIONS.md`](DECISIONS.md) | Index of Architecture Decision Records |
| [`CONTEXT.md`](CONTEXT.md) | Ubiquitous language — canonical glossary for every domain term |
| [`SAGA_PATTERNS.md`](SAGA_PATTERNS.md) | Distributed transaction patterns via Temporal (mostly Planned) |
| [`ECOSYSTEM_FUTURE_PROOF.md`](ECOSYSTEM_FUTURE_PROOF.md) | Build-order corrections, phase priority analysis |
| [`CACHING_STRATEGY.md`](CACHING_STRATEGY.md) | Multi-layer caching strategy (Redis, HTTP, CDN) |
| [`FEATURE_FLAGS.md`](FEATURE_FLAGS.md) | Feature flag system and rollout policies |
| [`NETWORK_ARCHITECTURE.md`](NETWORK_ARCHITECTURE.md) | VPC / edge target topology (Planned) |
| [`CONTAINER_ARCHITECTURE.md`](CONTAINER_ARCHITECTURE.md) | Dockerfile and image standards |
| [`EXTERNAL_INTEGRATIONS.md`](EXTERNAL_INTEGRATIONS.md) | Third-party integration matrix |

### Product & Roadmap

| Document | Purpose |
| --- | --- |
| [`PRD.md`](PRD.md) | Product requirements, actor definitions, user flows |
| [`ROADMAP.md`](ROADMAP.md) | Technical roadmap, phase breakdown, timeline Gantt |
| [`CHANGELOG.md`](CHANGELOG.md) | Unified history of breaking changes and feature releases |
| [`ECOSYSTEM_SERVICES.md`](ECOSYSTEM_SERVICES.md) | Food delivery and Grocery from address to support, with Swiggy public sources, Faltu code and checkout findings |
| [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) | Per-service implementation tracking |

### Setup & Development

| Document | Purpose |
| --- | --- |
| [`STAGE1_READING_LIST.md`](STAGE1_READING_LIST.md) | **Short path** — only Stage 1 docs a new hire needs |
| [`STAGE1_CHECKLIST.md`](STAGE1_CHECKLIST.md) | **Done enough** sign-off (smokes + gate + surface inventory) |
| [`STAGE2_CHECKLIST.md`](STAGE2_CHECKLIST.md) | Stage 2 lite: Typesense + auto-dispatch + my-jobs/loads |
| [`STAGE3_CHECKLIST.md`](STAGE3_CHECKLIST.md) | Stage 3 lite: cart reorder / Order again |
| [`STAGE4_CHECKLIST.md`](STAGE4_CHECKLIST.md) | Stage 4 lite: add items after payment (5 min) |
| [`STAGE5_CHECKLIST.md`](STAGE5_CHECKLIST.md) | Stage 5 lite: feature flags, Redis, domain kill switches, admin UI |
| [`IMPLEMENTATION_STAGES.md`](IMPLEMENTATION_STAGES.md) | **Forward plan** — Stages A–E to production (HTTPS/PSP/push → H3 dispatch → settlement → AI → events) |
| [`ONBOARDING.md`](ONBOARDING.md) | **Clone → first API call** with seed-aligned examples |
| [`SETUP.md`](SETUP.md) | Local development environment details |
| [`DEV_INFRA.md`](DEV_INFRA.md) | Local platform services (Redpanda, Valhalla, Temporal) — compose `platform` profile |
| [`ENV.md`](ENV.md) | Environment variable reference (Stage 1 table + inventory) |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | PR workflow, code standards, testing requirements |
| [`MONOREPO.md`](MONOREPO.md) | Workspace packages, exports, `pnpm verify` |
| [`DATA_MIGRATION.md`](DATA_MIGRATION.md) | Prisma migrate workflow, expand/contract, rollback |
| [`CI_CD_ARCHITECTURE.md`](CI_CD_ARCHITECTURE.md) | GitHub Actions gates, integration, deploy images |
| [`RELEASE_PROCESS.md`](RELEASE_PROCESS.md) | Ship from main, hotfix, rollback, release notes |
| [`DEPENDENCY_MANAGEMENT.md`](DEPENDENCY_MANAGEMENT.md) | pnpm policy, audits, lockfile |
| [`ERROR_HANDLING.md`](ERROR_HANDLING.md) | AppError envelope and HTTP mapping |
| [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) | Symptom → diagnosis → fix (Stage 1) |

### API & Data

| Document | Purpose |
| --- | --- |
| [`API.md`](API.md) | **Authoritative human API reference** — Stage 1 implemented endpoints only |
| [`openapi.yml`](openapi.yml) | **Authoritative machine contract** (OpenAPI 3.1) aligned to the monolith |
| [`standards/api-documentation.md`](standards/api-documentation.md) | Enterprise API documentation excellence standard |
| [`DATA_MODEL.md`](DATA_MODEL.md) | Entity-relationship model, engine responsibilities, data sovereignty |
| [`API_CONTRACT_MATRIX.md`](API_CONTRACT_MATRIX.md) | Stage 1 route matrix (IDs, sources, OpenAPI operationIds) |
| [`API_VERSIONING.md`](API_VERSIONING.md) | Planned date-based versioning policy (not enforced in Stage 1) |
| [`RATE_LIMITING.md`](RATE_LIMITING.md) | Stage 1 global limit + target per-endpoint design |
| [`WEBHOOKS_REFERENCE.md`](WEBHOOKS_REFERENCE.md) | Payment confirm idempotency + planned PSP webhooks |
| [`scripts/check-api-contract.mjs`](scripts/check-api-contract.mjs) | CI helper: OpenAPI ↔ Express routes ↔ matrix sync |

### Testing & Quality

| Document | Purpose |
| --- | --- |
| [`TEST_CATALOG.md`](TEST_CATALOG.md) | **Live** unit/integration test inventory |
| [`TESTING_STRATEGY.md`](TESTING_STRATEGY.md) | Testing pyramid, CI gates, quality requirements (includes Planned) |
| [`LOAD_TESTING.md`](LOAD_TESTING.md) | Load test scenarios, baselines, k6 configurations |
| [`PERFORMANCE_BUDGET.md`](PERFORMANCE_BUDGET.md) | API latency budgets and capacity triggers |
| [`AB_TESTING.md`](AB_TESTING.md) | A/B experimentation platform, Statsig integration |

### Security & Compliance

| Document | Purpose |
| --- | --- |
| [`AUTHENTICATION.md`](AUTHENTICATION.md) | Stage 1 JWT + planned identity |
| [`AUTHORIZATION.md`](AUTHORIZATION.md) | Owner-or-admin matrix + planned roles |
| [`SECURITY.md`](SECURITY.md) | Threat model, encryption, compliance deep dive |
| [`PRIVACY.md`](PRIVACY.md) | Data inventory, retention, subject rights |
| [`COMPLIANCE_MATRIX.md`](COMPLIANCE_MATRIX.md) | Control status table (DPDP/PCI/…) |
| [`SECRETS_MANAGEMENT.md`](SECRETS_MANAGEMENT.md) | Secret inventory and rotation |
| [`FRAUD_DETECTION.md`](FRAUD_DETECTION.md) | Three-tier fraud pipeline: rules + ML + LLM (Planned) |
| [`CONTENT_MODERATION.md`](CONTENT_MODERATION.md) | Auto-moderation (Design proposal) |
| [`GIG_WORKER_COMPLIANCE.md`](GIG_WORKER_COMPLIANCE.md) | Gig worker regulatory framework (Planned) |
| Root [`../SECURITY.md`](../SECURITY.md) | Vulnerability disclosure policy |
| Root [`../LICENSE`](../LICENSE) · [`../CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md) | Legal / conduct |

### Operations & Reliability

| Document | Purpose |
| --- | --- |
| [`ON_CALL.md`](ON_CALL.md) | Paging, first 15 minutes, handoff |
| [`OBSERVABILITY.md`](OBSERVABILITY.md) | Logging, metrics, tracing, health, alerting SSOT |
| [`RUNBOOK.md`](RUNBOOK.md) | Operational runbook — first response, escalation, service ownership |
| [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) | Stage 1 troubleshooting |
| [`INCIDENT_MANAGEMENT.md`](INCIDENT_MANAGEMENT.md) | Incident severity matrix, containment playbooks, post-mortem process |
| [`SLA_SLO.md`](SLA_SLO.md) | Service-level objectives, error budgets, burn rate policy |
| [`DISASTER_RECOVERY.md`](DISASTER_RECOVERY.md) | DR plan, RTO/RPO targets |
| [`BACKUP_RESTORE.md`](BACKUP_RESTORE.md) | Executable backup/restore playbook |
| [`SUPPORT_PLAYBOOK.md`](SUPPORT_PLAYBOOK.md) | L1/L2 order/payment support |
| [`CRASH_REPORTING.md`](CRASH_REPORTING.md) | Sentry crash reporting (Planned) |
| [`REALTIME_OPS_DASHBOARD.md`](REALTIME_OPS_DASHBOARD.md) | Fleet operations dashboard (Design proposal) |
| [`FAILURE_MODES.md`](FAILURE_MODES.md) | Known failure modes, impact analysis, mitigations |
| [`MCP_OPS_SERVER.md`](MCP_OPS_SERVER.md) | AI-assisted ops via MCP server (Design proposal) |
| [`DEPLOYMENT_TOPOLOGY.md`](DEPLOYMENT_TOPOLOGY.md) | Environment topology and deployment strategy |
| [`NOTIFICATIONS.md`](NOTIFICATIONS.md) | Push/SMS/email architecture (Planned) |

### Domain Deep-Dives

| Document | Purpose |
| --- | --- |
| [`modules/order.md`](modules/order.md) | **Order module** — creation, state machine, audit, access control, API docs |
| [`modules/payment.md`](modules/payment.md) | **Payment module** — checkout, idempotent confirm, refund risk scoring |
| [`modules/inventory.md`](modules/inventory.md) | **Inventory module** — slot-based stock levels, transactional reserve |
| [`ORDER_STATE_MACHINE.md`](ORDER_STATE_MACHINE.md) | 18-state formal transition graph with append-only audit |
| [`PAYMENT_ARCHITECTURE.md`](PAYMENT_ARCHITECTURE.md) | Multi-PSP payment flow, webhook idempotency, circuit breakers |
| [`DISPATCH_ENGINE.md`](DISPATCH_ENGINE.md) | Fleet telemetry, Eagle Eye monitoring, demand clustering |
| [`DISPATCH_SCORING_V2.md`](DISPATCH_SCORING_V2.md) | Multi-factor rider scoring algorithm |
| [`DELIVERY_MATCHING.md`](DELIVERY_MATCHING.md) | Rider assignment, offer lifecycle, H3 geospatial indexing |
| [`INVENTORY_SYSTEM.md`](INVENTORY_SYSTEM.md) | Inventory design proposals. See [current Grocery reservations](ECOSYSTEM_SERVICES.md#grocery) for PostgreSQL stock handling. |
| [`SEARCH_ARCHITECTURE.md`](SEARCH_ARCHITECTURE.md) | Typesense + Qwen2 semantic search, hybrid BM25/vector RRF |
| [`SERVICEABILITY.md`](SERVICEABILITY.md) | Buyer destination, outlet coverage, operating hours and checkout checks |
| [`GEO_INDEXING.md`](GEO_INDEXING.md) | Geospatial indexing strategy for rider discovery |
| [`DARK_STORE_OPS.md`](DARK_STORE_OPS.md) | Dark store operations, picker workflows, slot contention |
| [`DARK_STORE_SITE_SELECTION.md`](DARK_STORE_SITE_SELECTION.md) | Site selection algorithm for new dark store locations |
| [`REVERSE_LOGISTICS.md`](REVERSE_LOGISTICS.md) | Return state machine, AI image classification for auto-refund |
| [`DYNAMIC_PRICING.md`](DYNAMIC_PRICING.md) | ML surge detection, zone-based multipliers |
| [`MULTI_CITY_CONFIG.md`](MULTI_CITY_CONFIG.md) | Multi-city deployment configuration and per-city tuning |
| [`EV_FLEET_TRANSITION.md`](EV_FLEET_TRANSITION.md) | EV fleet mandate compliance, TCO analysis |
| [`LOCATION_INGESTION.md`](LOCATION_INGESTION.md) | Real-time location ingestion pipeline for rider GPS |

### AI & Intelligence

| Document | Purpose |
| --- | --- |
| [`ai-integration-plan.md`](ai-integration-plan.md) | AI integration strategy, LLM topology, model selection |

### Cost & Analytics

| Document | Purpose |
| --- | --- |
| [`COST_OPTIMIZATION.md`](COST_OPTIMIZATION.md) | Infrastructure cost optimization strategy |
| [`ANALYTICS_INSTRUMENTATION.md`](ANALYTICS_INSTRUMENTATION.md) | Analytics event taxonomy, instrumentation patterns |

### Design System & Clients

| Document | Purpose |
| --- | --- |
| [`UI_UX_SYSTEM.md`](UI_UX_SYSTEM.md) | Liquid Design System — tokens, typography, components, LEE states, accessibility, motion |
| [`SCREEN_ARCHITECTURE.md`](SCREEN_ARCHITECTURE.md) | Screen taxonomy and architecture for all app surfaces |
| [`APP_PERFORMANCE.md`](APP_PERFORMANCE.md) | Client performance budgets (Planned) |
| [`ACCESSIBILITY.md`](ACCESSIBILITY.md) | WCAG targets and testing gates |
| [`LOCALIZATION.md`](LOCALIZATION.md) | i18n strategy (English MVP → multi-locale) |
| [`FRONTEND_ARCHITECTURE.md`](FRONTEND_ARCHITECTURE.md) | Web (Vite/React) architecture (Planned) |
| [`apps/APP_INTERNALS.md`](apps/APP_INTERNALS.md) | Shared client internals (Planned) |

### Apps (specs)

| Document | Purpose |
| --- | --- |
| [`apps/APP_ARCHITECTURE.md`](apps/APP_ARCHITECTURE.md) | Cross-app architecture, shared patterns, nav structure |
| [`apps/buyer-app.md`](apps/buyer-app.md) | Consumer ordering experience |
| [`apps/buyer-voice.md`](apps/buyer-voice.md) | Voice search: states, seam, REAL/MOCKED matrix, E2E quirks |
| [`apps/delivery-app.md`](apps/delivery-app.md) | Rider delivery, GPS, earnings, fatigue management |

### Research

| Document | Purpose |
| --- | --- |
| [`research/ECOSYSTEM_ANALYSIS_2026-07-19.md`](research/ECOSYSTEM_ANALYSIS_2026-07-19.md) | Comprehensive doc analysis — consistency audit across 125+ files |
| [`research/RESEARCH_FINDINGS_2026-07-17.md`](research/RESEARCH_FINDINGS_2026-07-17.md) | Industry pattern research (Swiggy, Zomato, Zepto, DoorDash) |
| [`research/RESEARCH_FINDINGS_2026-07-18.md`](research/RESEARCH_FINDINGS_2026-07-18.md) | UX research — buyer, rider, picker patterns |
| [`research/UX_RESEARCH_SYNTHESIS.md`](research/UX_RESEARCH_SYNTHESIS.md) | UX research synthesis and design recommendations |
| [`research/UX_ACTION_PLAN.md`](research/UX_ACTION_PLAN.md) | UX improvement roadmap and prioritized actions |
| [`research/UX_WEB_RESEARCH_SUPPLEMENT.md`](research/UX_WEB_RESEARCH_SUPPLEMENT.md) | Web-focused UX research supplement |
| [`research/LANGUAGE_STRATEGY.md`](research/LANGUAGE_STRATEGY.md) | Multi-language service architecture strategy |
| [`research/AI_USE_CASES_EXPLORATION_2026-07-19.md`](research/AI_USE_CASES_EXPLORATION_2026-07-19.md) | AI use case exploration and feasibility assessment |
| [`research/AI_SDK_LANDSCAPE_2026-07-19.md`](research/AI_SDK_LANDSCAPE_2026-07-19.md) | AI SDK landscape survey and recommendation |
| [`research/VOICE_SHOPPING_EXPLORATION_2026-07-19.md`](research/VOICE_SHOPPING_EXPLORATION_2026-07-19.md) | Voice commerce exploration for AI Shopping Assistant |
| [`research/swiggy-ecosystem/README.md`](research/swiggy-ecosystem/README.md) | **Swiggy ecosystem research & Faltu audit** — actor journeys, dated REA evidence, public sources and gap analysis |
| [`research/swiggy-ecosystem/EVIDENCE_LEDGER.md`](research/swiggy-ecosystem/EVIDENCE_LEDGER.md) | Evidence ledger with source, confidence and unknowns |
| [`research/swiggy-ecosystem/FALTU_GAP_MATRIX.md`](research/swiggy-ecosystem/FALTU_GAP_MATRIX.md) | Dated capability comparison and priorities. See [Food and Instamart evidence](ECOSYSTEM_SERVICES.md#what-swiggy-publishes) for the service review. |
| [`standards/SWIGGY_ARCHITECTURE_PATTERNS.md`](standards/SWIGGY_ARCHITECTURE_PATTERNS.md) | Public architecture patterns and Faltu adaptations |
| [`standards/SWIGGY_BACKEND_PATTERNS.md`](standards/SWIGGY_BACKEND_PATTERNS.md) | Backend, fulfilment, reliability and search patterns |
| [`standards/SWIGGY_UI_UX_PATTERNS.md`](standards/SWIGGY_UI_UX_PATTERNS.md) | Design-system, buyer and role-app UX evidence |

### Architecture Decision Records

| Document | Purpose |
| --- | --- |
| [`adr/`](adr/) | 45 ADRs covering every major architectural decision |
| [`adr/TEMPLATE.md`](adr/TEMPLATE.md) | ADR template with Context/Decision/Consequences/Migration Plan |

### Audit

| Document | Purpose |
| --- | --- |
| [`audit/ENGINEERING_ENVIRONMENT_TRACKER_2026-12-14.md`](audit/ENGINEERING_ENVIRONMENT_TRACKER_2026-12-14.md) | **Current engineering-environment evidence and single task tracker** — environment, CI and remote-agent status at recorded revisions |
| [`audit/DOCUMENTATION_RECONCILIATION_2026-11-23.md`](audit/DOCUMENTATION_RECONCILIATION_2026-11-23.md) | Focused documentation corrections and unexecuted verification gates |
| [`audit/RELEASE_VERIFICATION_GATES_2026-11-23.md`](audit/RELEASE_VERIFICATION_GATES_2026-11-23.md) | Dated release integration blockers; no production certification |
| [`audit/architecture-review-2026-11-16-fourth-pass.md`](audit/architecture-review-2026-11-16-fourth-pass.md) | Historical architecture review at `821450ae` |
| [`audit/buyer-mobile-ui-ux-reaudit-2026-11-15.md`](audit/buyer-mobile-ui-ux-reaudit-2026-11-15.md) | **Dated buyer-mobile UI/UX re-audit** — source-backed findings, device validation gate and prioritized fixes |
| [`audit/remaining-engineering-operator-runbook-2026-11-15.md`](audit/remaining-engineering-operator-runbook-2026-11-15.md) | **Dated remaining-work operator runbook** — Actions recovery, effective add-items kill switch, inventory, Bihar city and ETA execution gates |
| [`audit/BUYER_MOBILE_UX_EXECUTION_BACKLOG_2026-11-15.md`](audit/BUYER_MOBILE_UX_EXECUTION_BACKLOG_2026-11-15.md) | **Dated buyer-mobile UX execution backlog** — issue links, statuses, acceptance criteria and verification gates |
| [`audit/ECOSYSTEM_DOCUMENTATION_RECONCILIATION_2026-11-13.md`](audit/ECOSYSTEM_DOCUMENTATION_RECONCILIATION_2026-11-13.md) | **Historical source inventory and documentation reconciliation** — modules, app workspaces, CI evidence and follow-up priorities |
| [`audit/ENGINEERING_NEXT_PRIORITIES_2026-11-13.md`](audit/ENGINEERING_NEXT_PRIORITIES_2026-11-13.md) | **Dated engineering execution queue** — CI runner blocker, merged safety changes, lifecycle test correction and exact next verification order |
| [`audit/architecture-audit-2026-11-09.md`](audit/architecture-audit-2026-11-09.md) | Current-head architecture audit, release gates and prioritized phases |
| [`audit/inventory-reconciliation-operator-runbook-2026-11-09.md`](audit/inventory-reconciliation-operator-runbook-2026-11-09.md) | Safe read-only inventory discrepancy investigation and escalation |
| [`audit/serviceability-eta-measurement-plan-2026-11-09.md`](audit/serviceability-eta-measurement-plan-2026-11-09.md) | Current ETA baseline, stage metrics and measurement-first rollout |
| [`audit/documentation-gap-analysis-2026-07-25.md`](audit/documentation-gap-analysis-2026-07-25.md) | **Full documentation gap analysis** — missing docs, duplicates, roadmap, priority matrix |
| [`audit/AUDIT_REPORT.md`](audit/AUDIT_REPORT.md) | Security audit findings and remediation status |
| [`audit/engineering-review-v2.md`](audit/engineering-review-v2.md) | Engineering review v2 — architecture and implementation |
| [`audit/engineering-review-v2-implementation.md`](audit/engineering-review-v2-implementation.md) | Implementation report (Historical) |
| [`audit/monorepo-audit.md`](audit/monorepo-audit.md) | Monorepo structure, tooling, and CI audit |

### Archive

Superseded docs are no longer retained on disk — `docs/archive/` was removed
2026-10-18. Historical material (CHANGELOG-through-2026-08-02, migration notes,
the deprecated dark-store-app spec) is recoverable from git history. New
superseded docs go straight to a commit message or `docs/CHANGELOG.md`, not a
long-lived archive folder.

---

## Quick Links

- [Root README](../README.md) — project overview, architecture, installation, API reference
- [ADR Index](DECISIONS.md) — index of all 45 architecture decisions
- [Backend Canonical](BACKEND_CANONICAL.md) — service conventions and layering pattern
- [App Architecture](apps/APP_ARCHITECTURE.md) — cross-app patterns and conventions
