# Documentation Index

> Navigation hub for the WerOne monorepo — 93 documents across 8 directories.
>
> **For project overview, quick start, and architectural summary, start with [`../README.md`](../README.md).**

**Last Updated:** 2026-07-19

---

## Quick Navigation

| Role | Start Here |
| --- | --- |
| **New engineer** | [`../README.md`](../README.md) → [`SETUP.md`](SETUP.md) → [`ARCHITECTURE.md`](ARCHITECTURE.md) → [`CONTRIBUTING.md`](CONTRIBUTING.md) |
| **Product manager** | [`PRD.md`](PRD.md) → [`ROADMAP.md`](ROADMAP.md) → [`research/`](research/) |
| **Architect** | [`ARCHITECTURE.md`](ARCHITECTURE.md) → [`DECISIONS.md`](DECISIONS.md) → [`adr/`](adr/) → [`CONTEXT.md`](CONTEXT.md) |
| **Operator / SRE** | [`RUNBOOK.md`](RUNBOOK.md) → [`INCIDENT_MANAGEMENT.md`](INCIDENT_MANAGEMENT.md) → [`SLA_SLO.md`](SLA_SLO.md) → [`DISASTER_RECOVERY.md`](DISASTER_RECOVERY.md) |
| **Mobile developer** | [`apps/APP_ARCHITECTURE.md`](apps/APP_ARCHITECTURE.md) → [`UI_UX_SYSTEM.md`](UI_UX_SYSTEM.md) → app-specific docs |
| **Backend developer** | [`ARCHITECTURE.md`](ARCHITECTURE.md) → [`API.md`](API.md) → [`BACKEND_CANONICAL.md`](BACKEND_CANONICAL.md) → [`TESTING_STRATEGY.md`](TESTING_STRATEGY.md) |

---

## Document Catalog

### Architecture & Design

| Document | Purpose |
| --- | --- |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | System architecture, service topology, data flow, deployment strategy |
| [`DECISIONS.md`](DECISIONS.md) | Index of 23 Architecture Decision Records |
| [`CONTEXT.md`](CONTEXT.md) | Ubiquitous language — canonical glossary for every domain term |
| [`SAGA_PATTERNS.md`](SAGA_PATTERNS.md) | Distributed transaction patterns via Temporal |
| [`ECOSYSTEM_FUTURE_PROOF.md`](ECOSYSTEM_FUTURE_PROOF.md) | Build-order corrections, phase priority analysis |
| [`BACKEND_CANONICAL.md`](BACKEND_CANONICAL.md) | Backend service conventions and patterns |

### Product & Roadmap

| Document | Purpose |
| --- | --- |
| [`PRD.md`](PRD.md) | Product requirements, actor definitions, user flows |
| [`ROADMAP.md`](ROADMAP.md) | Technical roadmap, phase breakdown, timeline Gantt |
| [`CHANGELOG.md`](CHANGELOG.md) | Unified history of breaking changes and feature releases |
| [`ECOSYSTEM_SERVICES.md`](ECOSYSTEM_SERVICES.md) | Cross-service dependency map and ownership |

### Setup & Development

| Document | Purpose |
| --- | --- |
| [`SETUP.md`](SETUP.md) | Local development environment — clone to running in 5 commands |
| [`ENV.md`](ENV.md) | Environment variable reference (80+ variables) |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | PR workflow, code standards, testing requirements |

### API & Data

| Document | Purpose |
| --- | --- |
| [`API.md`](API.md) | Full API reference — all endpoints, headers, error codes |
| [`DATA_MODEL.md`](DATA_MODEL.md) | Entity-relationship model, engine responsibilities, data sovereignty |
| [`API_CONTRACT_MATRIX.md`](API_CONTRACT_MATRIX.md) | Cross-service PACT contract inventory |
| [`API_VERSIONING.md`](API_VERSIONING.md) | Date-based versioning policy and sunset schedule |

### Testing & Quality

| Document | Purpose |
| --- | --- |
| [`TESTING_STRATEGY.md`](TESTING_STRATEGY.md) | Testing pyramid, CI gates, quality requirements |
| [`LOAD_TESTING.md`](LOAD_TESTING.md) | Load test scenarios, baselines, k6 configurations |
| [`AB_TESTING.md`](AB_TESTING.md) | A/B experimentation platform, Statsig integration |

### Security & Compliance

| Document | Purpose |
| --- | --- |
| [`SECURITY.md`](SECURITY.md) | Threat model, auth, encryption, compliance (DPDP/GDPR/PCI/FSSAI) |
| [`FRAUD_DETECTION.md`](FRAUD_DETECTION.md) | Three-tier fraud pipeline: rules + ML + LLM |
| [`CONTENT_MODERATION.md`](CONTENT_MODERATION.md) | Auto-moderation of reviews, images, seller content |
| [`GIG_WORKER_COMPLIANCE.md`](GIG_WORKER_COMPLIANCE.md) | Gig worker registration, social security, state compliance |

### Operations & Reliability

| Document | Purpose |
| --- | --- |
| [`RUNBOOK.md`](RUNBOOK.md) | Operational runbook — first response, escalation, service ownership |
| [`INCIDENT_MANAGEMENT.md`](INCIDENT_MANAGEMENT.md) | Incident severity matrix, containment playbooks, post-mortem process |
| [`SLA_SLO.md`](SLA_SLO.md) | Service-level objectives, error budgets, burn rate policy |
| [`DISASTER_RECOVERY.md`](DISASTER_RECOVERY.md) | DR plan, RTO/RPO targets, backup/restore procedures |
| [`CRASH_REPORTING.md`](CRASH_REPORTING.md) | Sentry crash reporting for all 11 apps |
| [`REALTIME_OPS_DASHBOARD.md`](REALTIME_OPS_DASHBOARD.md) | Fleet operations dashboard — live SLA monitoring |
| [`FAILURE_MODES.md`](FAILURE_MODES.md) | Known failure modes, impact analysis, mitigations |
| [`MCP_OPS_SERVER.md`](MCP_OPS_SERVER.md) | AI-assisted ops via MCP server (9 tools, 6 resources) |

### Domain Deep-Dives

| Document | Purpose |
| --- | --- |
| [`ORDER_STATE_MACHINE.md`](ORDER_STATE_MACHINE.md) | 18-state formal transition graph with append-only audit |
| [`PAYMENT_ARCHITECTURE.md`](PAYMENT_ARCHITECTURE.md) | Multi-PSP payment flow, webhook idempotency, circuit breakers |
| [`DISPATCH_ENGINE.md`](DISPATCH_ENGINE.md) | Fleet telemetry, Eagle Eye monitoring, demand clustering |
| [`DISPATCH_SCORING_V2.md`](DISPATCH_SCORING_V2.md) | Multi-factor rider scoring algorithm |
| [`DELIVERY_MATCHING.md`](DELIVERY_MATCHING.md) | Rider assignment, offer lifecycle, H3 geospatial indexing |
| [`INVENTORY_SYSTEM.md`](INVENTORY_SYSTEM.md) | Redis DECR hot path, soft reservations, FEFO picking |
| [`SEARCH_ARCHITECTURE.md`](SEARCH_ARCHITECTURE.md) | Typesense + Qwen2 semantic search, hybrid BM25/vector RRF |
| [`SERVICEABILITY.md`](SERVICEABILITY.md) | H3/GeoHash O(1) serviceability checks |
| [`GEO_INDEXING.md`](GEO_INDEXING.md) | Geospatial indexing strategy for rider discovery |
| [`DARK_STORE_OPS.md`](DARK_STORE_OPS.md) | Dark store operations, picker workflows, slot contention |
| [`DARK_STORE_SITE_SELECTION.md`](DARK_STORE_SITE_SELECTION.md) | Site selection algorithm for new dark store locations |
| [`REVERSE_LOGISTICS.md`](REVERSE_LOGISTICS.md) | Return state machine, AI image classification for auto-refund |
| [`DYNAMIC_PRICING.md`](DYNAMIC_PRICING.md) | ML surge detection, zone-based multipliers |
| [`MULTI_CITY_CONFIG.md`](MULTI_CITY_CONFIG.md) | Multi-city deployment configuration and per-city tuning |
| [`EV_FLEET_TRANSITION.md`](EV_FLEET_TRANSITION.md) | EV fleet mandate compliance, TCO analysis |

### AI & Intelligence

| Document | Purpose |
| --- | --- |
| [`ai-integration-plan.md`](ai-integration-plan.md) | AI integration strategy, LLM topology, model selection |

### Cost & Analytics

| Document | Purpose |
| --- | --- |
| [`COST_OPTIMIZATION.md`](COST_OPTIMIZATION.md) | Infrastructure cost optimization strategy |
| [`ANALYTICS_INSTRUMENTATION.md`](ANALYTICS_INSTRUMENTATION.md) | Analytics event taxonomy, instrumentation patterns |

### Design System

| Document | Purpose |
| --- | --- |
| [`UI_UX_SYSTEM.md`](UI_UX_SYSTEM.md) | Liquid Design System — tokens, components, glassmorphism |

### Apps (11 active)

| Document | Purpose |
| --- | --- |
| [`apps/APP_ARCHITECTURE.md`](apps/APP_ARCHITECTURE.md) | Cross-app architecture, shared patterns, nav structure |
| [`apps/buyer-app.md`](apps/buyer-app.md) | Consumer ordering experience |
| [`apps/delivery-app.md`](apps/delivery-app.md) | Rider delivery, GPS, earnings, fatigue management |
| [`apps/picker-packer-app.md`](apps/picker-packer-app.md) | In-store picking, packing, handoff workflows |
| [`apps/kitchen-app.md`](apps/kitchen-app.md) | Kitchen display system, station management |
| [`apps/partner-app.md`](apps/partner-app.md) | Partner store management, catalog, analytics |
| [`apps/manager-app.md`](apps/manager-app.md) | Single-facility ops oversight |
| [`apps/admin-app.md`](apps/admin-app.md) | System-wide admin, fraud console, fleet ops |
| [`apps/support-agent-app.md`](apps/support-agent-app.md) | Ticket queue, AI-assisted replies, refund processing |
| [`apps/rider-onboarding-app.md`](apps/rider-onboarding-app.md) | Rider KYC, document upload, training |
| [`apps/supplier-app.md`](apps/supplier-app.md) | B2B inventory management, fulfillment, settlements |
| [`apps/ad-platform.md`](apps/ad-platform.md) | Retail media / ad platform for partners |

### Research

| Document | Purpose |
| --- | --- |
| [`research/ECOSYSTEM_ANALYSIS_2026-07-19.md`](research/ECOSYSTEM_ANALYSIS_2026-07-19.md) | Comprehensive doc analysis — consistency audit of all 93 docs |
| [`research/RESEARCH_FINDINGS_2026-07-17.md`](research/RESEARCH_FINDINGS_2026-07-17.md) | Industry pattern research (Swiggy, Zomato, Zepto, DoorDash) |
| [`research/RESEARCH_FINDINGS_2026-07-18.md`](research/RESEARCH_FINDINGS_2026-07-18.md) | UX research — buyer, rider, picker patterns |
| [`research/UX_RESEARCH_SYNTHESIS.md`](research/UX_RESEARCH_SYNTHESIS.md) | UX research synthesis and design recommendations |
| [`research/UX_ACTION_PLAN.md`](research/UX_ACTION_PLAN.md) | UX improvement roadmap and prioritized actions |
| [`research/UX_WEB_RESEARCH_SUPPLEMENT.md`](research/UX_WEB_RESEARCH_SUPPLEMENT.md) | Web-focused UX research supplement |
| [`research/LANGUAGE_STRATEGY.md`](research/LANGUAGE_STRATEGY.md) | Multi-language service architecture strategy |

### Architecture Decision Records

| Document | Purpose |
| --- | --- |
| [`adr/`](adr/) | 23 ADRs covering every major architectural decision |
| [`adr/TEMPLATE.md`](adr/TEMPLATE.md) | ADR template with Context/Decision/Consequences/Migration Plan |

### Audit

| Document | Purpose |
| --- | --- |
| [`audit/AUDIT_REPORT.md`](audit/AUDIT_REPORT.md) | Security audit findings and remediation status |

### Archive

| Document | Purpose |
| --- | --- |
| [`archive/`](archive/) | Superseded docs retained for reference |

---

## Quick Links

- [Root README](../README.md) — project overview, architecture, installation, API reference
- [ADR Index](DECISIONS.md) — index of all 23 architecture decisions
- [Backend Canonical](BACKEND_CANONICAL.md) — service conventions and layering pattern
- [App Architecture](apps/APP_ARCHITECTURE.md) — cross-app patterns and conventions
