# WerOne Documentation Gap Analysis & Expansion Report

**Date:** 2026-07-25
**Scope:** Full documentation repository (`docs/`, root `README.md`, package READMEs, CI doc gates)
**Corpus:** **146** Markdown files · **~40,700** lines
**Code reality (Stage 1):** Modular monolith (`@faltu/monolith`) + WS gateway · modules `order` / `payment` / `inventory` · PostgreSQL + Redis · **no mobile/web app packages in tree**
**Prior audit:** [`standards/documentation-audit-report.md`](../standards/documentation-audit-report.md) — superseded on gap list where this report differs (notably **OBSERVABILITY.md now exists**)
**Standards:** [`standards/documentation-excellence.md`](../standards/documentation-excellence.md)

**Audit roles represented:** Distinguished Engineer · Principal/Staff SWE · Enterprise/Software Architect · Technical Writer · Documentation Engineer · DevOps · Security · SRE · Platform · Backend/Frontend/Mobile · Database · QA · Open Source Maintainer

---

# 10. Executive Summary

## Snapshot

WerOne has an **unusually rich documentation corpus** for a Stage 1 modular monolith: deep domain design, 44 ADRs, a strong truth hierarchy (`IMPLEMENTATION_STATUS` → `API.md` → `BACKEND_CANONICAL`), automated doc quality gates (`pnpm check:docs`, `pnpm check:api-contract`), and role-based navigation in `docs/README.md`.

The primary risk is **scale without hierarchy**: ~65 root-level design docs, many **Planned**, describe a 11-app / multi-service q-commerce platform while the live surface is **~9 HTTP routes + WebSocket health**. Without continuous truth-labeling and consolidation, onboarding and operations will suffer from **signal drowning** and **false confidence** (treating Planned docs as runtime contracts).

## Strengths (evidence-based)

| Strength | Evidence |
| --- | --- |
| Truth hierarchy | `docs/README.md`, `IMPLEMENTATION_STATUS.md`, Stage 1 notes on most major docs |
| Live API contract | `API.md` (1286 ln) + `openapi.yml` + contract matrix + CI sync |
| Onboarding path | `ONBOARDING.md` → seed IDs → JWT mint → first order call |
| ADR volume | 44 ADRs + `DECISIONS.md` index + `TEMPLATE.md` |
| Doc standards | `standards/*` excellence + quality checklist + API standard |
| Observability hub | `OBSERVABILITY.md` (2026-07-25) consolidates logs/metrics/traces/health |
| Domain depth | Orders, payments, dispatch, inventory, search, security, DR, SLA |
| Automation | `check-docs.sh`, `check-api-contract.mjs` in CI |

## Critical problems

1. **Planned-heavy surface area:** ~30 root docs marked `Status: Planned` vs ~11 Implemented — design library dominates operations library.
2. **ADR topic duplicates:** Redpanda (`016`/`030`), Typesense (`017`/`029`), monorepo (`003`/`033`), Firebase (`001`/`038`) without clear supersession links in all cases.
3. **App docs without apps:** 12 app specs under `docs/apps/` while `apps/` contains only `backend/monolith` and `backend/ws-gateway`.
4. **Ops runbooks incomplete for production:** DR and runbook exist, but dedicated on-call, backup restore drills, release process, and CI/CD architecture are missing or embedded.
5. **Security sprawl:** AuthN/AuthZ/privacy/compliance live mostly inside a 1074-line `SECURITY.md` without digests for engineers who need one concern.
6. **Internal accuracy drift:** `IMPLEMENTATION_STATUS` still describes `API.md` as aspirational in places while `API.md` is Stage-1-only — meta-docs lag reality.
7. **Open-source hygiene gaps:** No root `LICENSE`; limited contributor/OSS governance beyond `CONTRIBUTING.md`.
8. **Diagram coverage uneven:** Mermaid present in only **~16** files; many domain docs lack sequence/state diagrams.
9. **Thin vs thick inventory mismatch:** Live inventory HTTP is one GET; `INVENTORY_SYSTEM.md` mixes partial live + large planned FEFO/sync narrative in 99 lines without enough Stage-1 procedure depth.
10. **Flat root navigation tax:** 65 root `*.md` files rely on the index; discovery fails offline the README.

## Strategic recommendation

**Do not write 50 more aspirational docs.** For the next 90 days:

1. **Harden Stage-1 truth** (on-call, release, CI/CD, data migration, troubleshooting, auth digest).
2. **Consolidate duplicates** (ADRs + dispatch + audit twins).
3. **Label or archive** Planned app/domain docs that have no code path within 2 stages.
4. **Defer folder big-bang** until link automation exists; improve navigation via index + tags first.

**Highest long-term ROI documents:** `ON_CALL.md`, `RELEASE_PROCESS.md`, `CI_CD_ARCHITECTURE.md`, `DATA_MIGRATION.md`, `AUTHENTICATION.md`, `TROUBLESHOOTING.md`, `COMPLIANCE_MATRIX.md`, ADR supersession cleanup.

---

# 1. Documentation Audit Report

## 1.1 Inventory by area

| Area | Path / files | Count (approx) | Health |
| --- | --- | --- | --- |
| Root engineering docs | `docs/*.md` | 65 | Mixed — strong gates, Planned overload |
| ADRs | `docs/adr/` | 44 + template | High volume; duplicate topics; status mix Accepted/Proposed |
| Apps | `docs/apps/` | 13 | Spec-quality; **no matching app packages** |
| Research | `docs/research/` | 10 | Historical value; low day-to-day navigation weight |
| Archive | `docs/archive/` | 5 | OK; needs retention policy |
| Audit | `docs/audit/` | 3+ this report | Good; some root twins (`engineering-review-v2.md`) |
| Standards | `docs/standards/` | 5 | Excellent |
| Machine contracts | `openapi.yml` / `.json` | 2 | Strong Stage 1 alignment |
| Scripts | `docs/scripts/` | 2 | CI-enforced |

## 1.2 Status distribution (root docs, approximate)

| Label | ~Count | Implication |
| --- | --- | --- |
| Planned | 30 | Design library; not runtime |
| Partial | 17 | Requires careful section reading |
| Implemented | 11 | Trust for Stage 1 work |
| Design proposal / Historical | handful | Must not be treated as live |

## 1.3 Code vs documentation reality

| Claim in docs ecosystem | Codebase fact |
| --- | --- |
| 11+ mobile/web apps | **No** `apps/buyer-app` etc.; only backend processes |
| 25-service architecture | Monolith mounts 3 modules + ws-gateway |
| Firebase Auth on edge | HS256 JWT via `@faltu/utils/auth` |
| Redpanda / Temporal / Typesense | Not in Stage 1 runtime |
| Extensive test pyramid | Unit + limited integration; many TESTING_STRATEGY sections aspirational |
| Monitoring stack | Pino + `/health`; no Prometheus/OTel live (`OBSERVABILITY.md` honest) |

## 1.4 Quality controls already in place

- Status labels and Last Updated headers (most files)
- `pnpm check:docs` (links, structure)
- `pnpm check:api-contract` (OpenAPI ↔ Express ↔ matrix)
- Excellence framework + API documentation standard
- Truth hierarchy banner in `docs/README.md`

## 1.5 Quality defects observed

| Defect | Examples |
| --- | --- |
| Missing Last Updated | `engineering-review-v2-implementation.md` |
| Status vocabulary drift | `Design Proposal` vs `Planned` vs `Partial / Planned` |
| Meta-doc lag | `IMPLEMENTATION_STATUS` API accuracy row outdated vs current `API.md` |
| Dual homes | `engineering-review-v2.md` at root **and** `audit/` |
| Thin ADRs + fat DECISIONS | Early ADRs ~17–30 lines; same content expanded in `DECISIONS.md` |
| Package naming brand split | Repo `werone` vs packages `@faltu/*` — not explained in one place |
| Filename case | `ai-integration-plan.md` vs `SCREAMING_SNAKE.md` majority |

## 1.6 Discipline coverage scorecard

| Discipline | Coverage | Grade | Notes |
| --- | --- | --- | --- |
| New developer onboarding | ONBOARDING, SETUP, MONOREPO, API | A− | Excellent Stage 1 path; weak for mobile (no apps) |
| Senior engineering | ARCHITECTURE, ADRs, BACKEND_CANONICAL | A | Too much Planned noise |
| Software architecture | ARCHITECTURE, ECOSYSTEM_*, SAGA, CACHING | A | Needs clearer Stage labels in body sections |
| Product management | PRD, ROADMAP, FEATURE_FLAGS, AB_TESTING | B+ | Missing release notes / deprecation product process |
| UI/UX | UI_UX_SYSTEM, SCREEN_ARCHITECTURE, research/UX* | A− | Accessibility not standalone; no live Storybook |
| Backend | API, modules docs, order/payment/inventory | A− | Error taxonomy / webhooks digests missing |
| Frontend (web) | Embedded in APP_ARCHITECTURE | C | No dedicated web architecture / BFF doc for Stage 1 |
| Mobile | apps/*, APP_PERFORMANCE, CRASH_REPORTING | C+ | Spec-only; no `APP_INTERNALS` for real code |
| DevOps | deploy workflow, DEPLOYMENT_TOPOLOGY | C+ | No CI/CD architecture doc; deploy is image push only |
| SRE | RUNBOOK, SLA_SLO, INCIDENT, OBSERVABILITY, FAILURE_MODES | B | Missing ON_CALL, capacity, backup drill playbook |
| Security | SECURITY (large), FRAUD, CONTENT_MODERATION | B+ | Needs AuthN/AuthZ/Privacy digests + compliance matrix |
| QA | TESTING_STRATEGY, LOAD_TESTING | B | Aspirational pyramid; little Stage 1 test catalog |
| Infrastructure | docker-compose, DEPLOYMENT_TOPOLOGY, COST | C+ | No network/container standards docs |
| Operations | RUNBOOK, MCP_OPS, REALTIME_OPS | B− | Design-heavy ops tools not live |
| Open Source | CONTRIBUTING | D+ | No LICENSE, CoC, governance, SECURITY.md disclosure path at root |
| Business continuity | DISASTER_RECOVERY | B | Needs executable backup/restore & game-day docs |

---

# 2. Documentation Gap Analysis

## 2.1 Category evaluation (required list)

| Category | Exists? | Primary docs | Gap severity |
| --- | --- | --- | --- |
| Project | Yes | README, ONBOARDING, SETUP, CONTRIBUTING, CHANGELOG | Low |
| Product | Yes | PRD, ROADMAP | Medium — release/deprecation process |
| Architecture | Yes | ARCHITECTURE, ECOSYSTEM_*, MONOREPO | Low–Med (Partial noise) |
| ADRs | Yes | adr/*, DECISIONS | Medium — duplicates, Proposed vs Accepted |
| Applications | Spec only | apps/* | High — no code, no internals |
| Backend | Yes | BACKEND_CANONICAL, modules | Medium — error/webhook digests |
| Frontend | Partial | APP_ARCHITECTURE web section | High |
| Mobile | Spec only | apps/*, SCREEN_*, APP_PERFORMANCE | High |
| APIs | Yes | API, openapi, matrix, versioning | Low for Stage 1 |
| Database | Partial | DATA_MODEL, Prisma schema | High — migration ops missing |
| Authentication | Embedded | SECURITY, ADRs 023–028, 038 | High — no single AuthN guide |
| Authorization | Embedded | SECURITY, ADR-026 | High |
| Security | Yes | SECURITY, audit/* | Medium |
| Privacy | Embedded | SECURITY sections | High — no Privacy/DPDP ops guide |
| Compliance | Partial | SECURITY, GIG_WORKER_COMPLIANCE | High — no matrix |
| Payments | Yes | PAYMENT_ARCHITECTURE, ADR-006/011 | Low–Med |
| Orders | Yes | ORDER_STATE_MACHINE | Low |
| Inventory | Partial | INVENTORY_SYSTEM | Medium — thin Stage 1 ops |
| Logistics / Dispatch / Delivery | Planned | DISPATCH_*, DELIVERY_*, LOCATION_* | Low until code |
| Search | Planned | SEARCH_ARCHITECTURE | Low until code |
| Notifications | **Missing** | — | Medium |
| AI | Yes | ai-integration-plan, research, MCP_OPS | Medium (all Planned) |
| Analytics | Planned | ANALYTICS_INSTRUMENTATION | Medium |
| Testing | Partial | TESTING_STRATEGY, LOAD_TESTING | Medium |
| Performance | Partial | APP_PERFORMANCE, LOAD_TESTING | High — no capacity/budget SSOT |
| Monitoring / Logging / Observability | Yes | OBSERVABILITY (new) | Low–Med — keep as SSOT |
| CI/CD | Embedded | workflows, TESTING_STRATEGY, reviews | High |
| Deployment | Partial | DEPLOYMENT_TOPOLOGY, deploy.yml | Medium |
| Infrastructure / Cloud | Partial | compose, topology, cost | High |
| Disaster Recovery | Yes | DISASTER_RECOVERY | Medium — drill procedures |
| Business Continuity | Partial | DR, SLA | Medium |
| Operations | Partial | RUNBOOK, FAILURE_MODES | Medium |
| Support | Spec | support-agent-app | High — no support playbook |
| Maintenance | Embedded | scattered | Medium |
| Feature Flags | Planned | FEATURE_FLAGS | Low until code |
| Localization | Research only | LANGUAGE_STRATEGY | High for multi-city India |
| Accessibility | Embedded | UI_UX_SYSTEM | Medium |
| Cost Optimization | Planned | COST_OPTIMIZATION | Low |
| Engineering Standards | Partial | CONTRIBUTING, standards | Medium — style/module patterns |
| Documentation Standards | Yes | standards/* | Low |
| Release Management | **Missing** | CHANGELOG only | Critical |
| Versioning | Planned | API_VERSIONING | Medium |
| Incident Management | Yes | INCIDENT_MANAGEMENT | Medium — on-call detail |
| Troubleshooting | Embedded | API troubleshooting section | High — no global guide |

## 2.2 Gap analysis dimensions

### Missing documentation

See **§3 Missing Documents List** (full specs). Highest impact: on-call, release process, CI/CD architecture, data migration, authentication/authorization digests, troubleshooting, privacy/compliance matrix, notifications, support playbook, localization, secrets management.

### Duplicate documentation

See **§4**. Notable: ADR pairs; dispatch trio; engineering-review dual homes; DECISIONS.md vs adr/*.md content duplication; research UX triad.

### Outdated documentation

| Document | Issue |
| --- | --- |
| `IMPLEMENTATION_STATUS.md` accuracy table | Still frames `API.md` as aspirational ~50 routes; Stage 1 API.md is constrained |
| `CONTENT_MODERATION.md` | Last Updated 2026-07-18; Design Proposal |
| `MCP_OPS_SERVER.md` | 2026-07-17; Design proposal |
| `DISPATCH_SCORING_V2.md` | 2026-07-20; relationship to DISPATCH_ENGINE unclear |
| `REALTIME_OPS_DASHBOARD.md` | Design proposal; not wired to OBSERVABILITY |
| Early thin ADRs (016, 017) | Superseded in practice by 030, 029 without formal Superseded status |
| `APP_ARCHITECTURE.md` | Cites RTK Query vs TanStack Query inconsistently vs ADR-004 |
| Package brand | `@faltu/*` vs product name WerOne unexplained |

### Overlapping documents

| Cluster | Files | Action |
| --- | --- | --- |
| Dispatch | DISPATCH_ENGINE, DISPATCH_SCORING_V2, DELIVERY_MATCHING | Merge scoring into engine; define matching boundary |
| Realtime | ADR-001, ADR-020, ws-gateway code, ARCHITECTURE | Single realtime SSOT section + ADR supersession |
| Search | ADR-017, ADR-029, SEARCH_ARCHITECTURE, archive split | Supersede thin ADR; one architecture doc |
| Event bus | ADR-016, ADR-030 | Supersede 016 → 030 |
| Monorepo | ADR-003, ADR-033, MONOREPO.md | Supersede or amend; one ops guide |
| Security auth | SECURITY + ADRs 023–028, 038 | Extract AUTHENTICATION.md / AUTHORIZATION.md |
| Observability | OBSERVABILITY, pieces in RUNBOOK/SECURITY/SLA | Keep OBSERVABILITY as SSOT; demote copies to links |
| Audit reviews | root engineering-review-v2*, audit/* | Single home under audit/ |

### Incorrect file placement

| File | Issue | Recommendation |
| --- | --- | --- |
| `docs/engineering-review-v2.md` | Duplicate of audit topic at root | Move/alias to `audit/` |
| `docs/engineering-review-v2-implementation.md` | Root + no date | Move to `audit/`, add date, archive when closed |
| `docs/ai-integration-plan.md` | Lowercase among SCREAMING_SNAKE | Rename `AI_INTEGRATION_PLAN.md` or move under `ai/` |
| Domain deep-dives at root | 20+ domain files | Optional later: `docs/domains/` |

### Naming inconsistencies

- Majority: `SCREAMING_SNAKE.md`
- Exceptions: `ai-integration-plan.md`, ADR kebab-case (good for ADRs)
- Status strings not enum-normalized
- Research dated filenames vs undated plans

### Missing cross-references

- Planned domain docs often lack “Live alternative: N/A — Stage X” back-links to IMPLEMENTATION_STATUS
- OBSERVABILITY not yet fully back-linked from FAILURE_MODES / CRASH_REPORTING / REALTIME_OPS
- Brand `@faltu` vs WerOne not documented in CONTEXT or MONOREPO
- App docs lack “No package in monorepo yet” banner consistency check

### Missing diagrams

Mermaid in ~16 files. Priority diagram gaps:

- Order create → pay → inventory reserve sequence (Stage 1)
- JWT auth sequence (Stage 1 actual)
- Deploy pipeline (CI → GHCR)
- Module dependency graph (packages)
- Incident severity → page → escalate
- Prisma schema ER (beyond DATA_MODEL prose)

### Missing examples

- Production-like `.env` matrix (non-secret) for deploy
- Failure injection examples for FAILURE_MODES
- Inventory reserve internal API usage (module-level)
- Rollback of a bad Prisma migration
- Hotfix release walkthrough

### Missing operational guidance

- Who is on call; how to page
- How to cut a release and write notes
- How to restore Postgres from backup
- How to rotate `JWT_SECRET`
- How to drain monolith connections

### Missing troubleshooting

- Global `TROUBLESHOOTING.md` (boot failures, Redis down, rate limit 429, JWT invalid, migrate fail)
- Support L1 script for order/payment states

### Missing security guidance (as standalone usable runbooks)

- Vulnerability disclosure (`SECURITY.md` at **repo root** — GitHub convention)
- Secrets rotation
- Dependency CVE response SLA
- Threat model for Stage 1 only (short)

---

# 3. Missing Documents List

> For each: name, filename, category, purpose, business value, audience, recommended contents (TOC), dependencies, priority, maintenance frequency.

---

### 3.1 On-Call Guide

| Field | Value |
| --- | --- |
| **Document Name** | On-Call Guide |
| **Suggested filename** | `docs/ON_CALL.md` (or `docs/operations/on-call.md`) |
| **Category** | Operations / SRE |
| **Purpose** | Define paging, shift handoff, first-15-minutes checklist, escalation contacts, and tooling for the person carrying the pager. |
| **Business Value** | Reduces MTTR; prevents single-hero dependency; makes hiring SREs viable; protects error budgets. |
| **Intended Audience** | SRE, DevOps, Backend on-call, Engineering managers |
| **Priority** | **Critical** |
| **Maintenance Frequency** | Monthly + after every SEV-1 |
| **Dependencies** | INCIDENT_MANAGEMENT, RUNBOOK, SLA_SLO, OBSERVABILITY, FAILURE_MODES, SECURITY |

**Recommended contents**

1. Purpose & scope (Stage 1 vs future multi-service)
2. On-call roster model (primary/secondary)
3. Shift schedule & handoff template
4. Severity → page policy (link SLA)
5. First 15 minutes checklist (health, logs, deploy, Redis, Postgres)
6. Escalation matrix (people + channels)
7. Tool access requirements (GHCR, DB, Redis, cloud)
8. Communication templates (status page, stakeholder update)
9. When to declare incident vs ticket
10. Post-shift notes / follow-ups
11. Training & shadow shifts
12. References

---

### 3.2 Release Process

| Field | Value |
| --- | --- |
| **Document Name** | Release Process |
| **Suggested filename** | `docs/RELEASE_PROCESS.md` |
| **Category** | DevOps / Operations / Product |
| **Purpose** | Standardize how code moves from PR → main → image → environment; versioning; hotfixes; release notes. |
| **Business Value** | Predictable shipping; fewer failed deploys; audit trail for compliance; product communication quality. |
| **Intended Audience** | Developers, DevOps, Product, SRE, QA |
| **Priority** | **Critical** |
| **Maintenance Frequency** | Every release / as pipeline changes |
| **Dependencies** | CHANGELOG, CONTRIBUTING, CI workflows, DEPLOYMENT_TOPOLOGY, API_VERSIONING, TESTING_STRATEGY |

**Recommended contents**

1. Release philosophy (main-based vs tags)
2. Version numbering (apps, APIs, Docker tags)
3. Pre-release checklist (tests, contract, docs, migrations)
4. Standard release procedure (step-by-step)
5. Hotfix procedure
6. Rollback criteria & steps
7. Release notes template
8. Feature flag coordination
9. DB migration coupling rules
10. Communication (internal / external)
11. Post-release verification
12. References

---

### 3.3 CI/CD Architecture

| Field | Value |
| --- | --- |
| **Document Name** | CI/CD Architecture |
| **Suggested filename** | `docs/CI_CD_ARCHITECTURE.md` |
| **Category** | DevOps |
| **Purpose** | Single source of truth for GitHub Actions gates, integration job, image build/push, secrets, and future environments. |
| **Business Value** | Faster pipeline changes; safer deploys; onboarding for platform engineers; clear ownership of quality gates. |
| **Intended Audience** | DevOps, Platform, Backend, QA |
| **Priority** | **Critical** |
| **Maintenance Frequency** | As workflows change |
| **Dependencies** | `.github/workflows/*`, TESTING_STRATEGY, SECURITY, RELEASE_PROCESS, MONOREPO |

**Recommended contents**

1. Overview diagram (PR → gate → integration → deploy)
2. Jobs & matrix (node 24, services Postgres/Redis)
3. Quality gates catalog (`typecheck`, `lint`, `test`, `build`, `check:api-contract`, `check:docs`)
4. Integration test environment
5. Artifact & image strategy (GHCR tags)
6. Deploy workflow current behavior & limits
7. Secrets & OIDC (current vs target)
8. Branch protections & required checks
9. Caching strategy (pnpm)
10. Failure playbook (flaky tests, registry auth)
11. Roadmap (staging, canary, SBOM)
12. References

---

### 3.4 Data Migration Guide

| Field | Value |
| --- | --- |
| **Document Name** | Data Migration Guide |
| **Suggested filename** | `docs/DATA_MIGRATION.md` |
| **Category** | Database |
| **Purpose** | Prisma migrate workflow, expand/contract, rollback, seed policy, zero-downtime rules. |
| **Business Value** | Prevents production data loss; safe schema evolution; consistent local/CI/prod. |
| **Intended Audience** | Backend, Database engineers, DevOps |
| **Priority** | **Critical** |
| **Maintenance Frequency** | As schema / Prisma version changes |
| **Dependencies** | ADR-044, DATA_MODEL, SETUP, ENV, DISASTER_RECOVERY, TESTING_STRATEGY |

**Recommended contents**

1. Principles (expand/contract, backward compatible deploys)
2. Local migrate vs `db push` policy
3. Creating a migration (commands)
4. Review checklist (locks, indexes concurrent, data backfill)
5. Deploy order (migrate then app vs multi-step)
6. Rollback strategies
7. Seed data policy (`seed-ids.ts`)
8. Multi-environment promotion
9. Dangerous operations (drop column, enum changes)
10. Verification queries
11. Troubleshooting migration failures
12. References

---

### 3.5 Troubleshooting Guide

| Field | Value |
| --- | --- |
| **Document Name** | Troubleshooting Guide |
| **Suggested filename** | `docs/TROUBLESHOOTING.md` |
| **Category** | Operations / Backend |
| **Purpose** | Symptom → diagnosis → fix for Stage 1 local and deployed systems. |
| **Business Value** | Cuts support load; accelerates onboarding; codifies tribal knowledge. |
| **Intended Audience** | Developers, SRE, Support Engineers, QA |
| **Priority** | **Critical** |
| **Maintenance Frequency** | Every release + after incidents |
| **Dependencies** | ONBOARDING, SETUP, RUNBOOK, API, OBSERVABILITY, ENV, FAILURE_MODES |

**Recommended contents**

1. How to use this guide
2. Boot & setup failures
3. Database connection / migrate / seed issues
4. Redis / rate limit / WS fan-out issues
5. Auth failures (JWT secret, expiry, roles)
6. Order/payment/inventory common errors
7. OpenAPI / contract check failures
8. CI failures catalog
9. Performance symptoms (slow /health)
10. Logging & request-id correlation
11. When to escalate
12. References

---

### 3.6 Authentication Guide

| Field | Value |
| --- | --- |
| **Document Name** | Authentication Guide |
| **Suggested filename** | `docs/AUTHENTICATION.md` |
| **Category** | Security / Backend |
| **Purpose** | Stage 1 JWT reality + planned Firebase/passkey/BFF path without requiring the full SECURITY tome. |
| **Business Value** | Correct client integration; fewer auth bugs; clear migration path. |
| **Intended Audience** | Backend, Mobile, Frontend, Security |
| **Priority** | **High** |
| **Maintenance Frequency** | As auth changes |
| **Dependencies** | SECURITY, API, ADR-023–028, 038, ENV, IMPLEMENTATION_STATUS |

**Recommended contents**

1. Stage 1 implemented auth (HS256 JWT)
2. Token claims & minting for local dev
3. Client usage (Authorization header)
4. Token validation middleware path
5. Public vs protected routes
6. Planned identity (Firebase / passkeys / BFF / DPoP) with stage labels
7. Session lifecycle (planned)
8. Security considerations
9. Testing auth
10. Troubleshooting
11. References

---

### 3.7 Authorization Guide

| Field | Value |
| --- | --- |
| **Document Name** | Authorization Guide |
| **Suggested filename** | `docs/AUTHORIZATION.md` |
| **Category** | Security / Backend |
| **Purpose** | Document Stage 1 owner-or-admin checks and target RBAC/ABAC/ReBAC model. |
| **Business Value** | Prevents privilege bugs; prepares multi-app roles. |
| **Intended Audience** | Backend, Security, Product, Support |
| **Priority** | **High** |
| **Maintenance Frequency** | As roles/resources change |
| **Dependencies** | AUTHENTICATION, SECURITY, ADR-026, API, CONTEXT (roles) |

**Recommended contents**

1. Stage 1 authorization matrix (resource × role × action)
2. Ownership rules (orders, payments)
3. Admin overrides
4. Planned role catalog (buyer, rider, picker, …)
5. ReBAC / relationship graph (planned)
6. Enforcement points in code
7. Testing authorization
8. Audit logging requirements
9. References

---

### 3.8 Backup & Restore Playbook

| Field | Value |
| --- | --- |
| **Document Name** | Backup & Restore Playbook |
| **Suggested filename** | `docs/BACKUP_RESTORE.md` |
| **Category** | Operations / Database |
| **Purpose** | Executable procedures for Postgres (and Redis if needed) backup, restore, and verification drills. |
| **Business Value** | Makes DR real; reduces RTO; compliance evidence. |
| **Intended Audience** | SRE, DevOps, Database |
| **Priority** | **High** |
| **Maintenance Frequency** | Quarterly drills + as infra changes |
| **Dependencies** | DISASTER_RECOVERY, RUNBOOK, DATA_MIGRATION, ENV, SLA_SLO |

**Recommended contents**

1. Scope & RPO/RTO pointers
2. What is backed up (Postgres, Redis optional, object storage planned)
3. Backup schedule & retention
4. Take backup (commands)
5. Restore procedure (step-by-step)
6. Point-in-time recovery (if/when WAL)
7. Verification checklist
8. Game-day schedule
9. Failure scenarios
10. References

---

### 3.9 Compliance Matrix

| Field | Value |
| --- | --- |
| **Document Name** | Compliance Requirements Matrix |
| **Suggested filename** | `docs/COMPLIANCE_MATRIX.md` |
| **Category** | Security / Compliance / Product |
| **Purpose** | Single table of DPDP, GDPR-like, PCI-DSS scope, FSSAI, gig-worker rules vs control status. |
| **Business Value** | Audit readiness; prioritizes eng work; avoids compliance theater. |
| **Intended Audience** | Security, Legal/Compliance, Architects, Product, Leadership |
| **Priority** | **High** |
| **Maintenance Frequency** | Quarterly |
| **Dependencies** | SECURITY, GIG_WORKER_COMPLIANCE, PAYMENT_ARCHITECTURE, PRIVACY (new), FRAUD_DETECTION |

**Recommended contents**

1. Frameworks in scope by stage
2. Matrix: requirement → control → owner → status → evidence doc
3. PCI SAQ scope statement
4. Data residency notes
5. Gaps & remediation roadmap
6. References

---

### 3.10 Privacy & Data Protection

| Field | Value |
| --- | --- |
| **Document Name** | Privacy & Data Protection |
| **Suggested filename** | `docs/PRIVACY.md` |
| **Category** | Security / Privacy |
| **Purpose** | Data inventory, lawful basis, retention, deletion, subject rights, logging redaction. |
| **Business Value** | DPDP readiness; trust; reduces legal risk. |
| **Intended Audience** | Security, Backend, Support, Product |
| **Priority** | **High** |
| **Maintenance Frequency** | Quarterly / as data model changes |
| **Dependencies** | DATA_MODEL, SECURITY, OBSERVABILITY, COMPLIANCE_MATRIX, CONTEXT |

**Recommended contents**

1. Data categories & systems of record
2. Retention schedule
3. Deletion / anonymization procedures
4. Subject access request process
5. Logging & PII redaction (link OBSERVABILITY)
6. Third-party processors
7. Stage labels (what Stage 1 actually stores)
8. References

---

### 3.11 Performance Budget & Capacity Planning

| Field | Value |
| --- | --- |
| **Document Name** | Performance Budgets & Capacity Planning |
| **Suggested filename** | `docs/PERFORMANCE_BUDGET.md` |
| **Category** | Performance / SRE |
| **Purpose** | Numeric budgets for API latency, app UX, and capacity model for Stage 1 and growth stages. |
| **Business Value** | Protects 10-minute delivery SLO; guides load tests and scaling spend. |
| **Intended Audience** | SRE, Backend, Mobile, Product |
| **Priority** | **High** |
| **Maintenance Frequency** | Quarterly / after load tests |
| **Dependencies** | SLA_SLO, LOAD_TESTING, APP_PERFORMANCE, OBSERVABILITY, COST_OPTIMIZATION |

**Recommended contents**

1. Product constraint (10 min p95 door)
2. API latency budgets (Stage 1)
3. Mobile/web budgets (link APP_PERFORMANCE)
4. Capacity model (RPS, DB connections, Redis)
5. Scaling triggers
6. Load test linkage
7. Review cadence
8. References

---

### 3.12 Dependency Management

| Field | Value |
| --- | --- |
| **Document Name** | Dependency Management |
| **Suggested filename** | `docs/DEPENDENCY_MANAGEMENT.md` |
| **Category** | DevOps / Security |
| **Purpose** | pnpm policy, lockfile, audits, upgrades, SBOM, ignored scripts allowlist. |
| **Business Value** | Supply-chain risk reduction; reproducible builds. |
| **Intended Audience** | Developers, Security, DevOps |
| **Priority** | **High** |
| **Maintenance Frequency** | Monthly |
| **Dependencies** | SECURITY, MONOREPO, CONTRIBUTING, CI_CD_ARCHITECTURE |

**Recommended contents**

1. Package manager rules (pnpm only)
2. Lockfile policy
3. Adding dependencies (criteria)
4. Update cadence & Dependabot/Renovate
5. `pnpm audit` process
6. SBOM generation (target)
7. License allow/deny
8. References

---

### 3.13 Webhooks Reference

| Field | Value |
| --- | --- |
| **Document Name** | Webhooks Reference |
| **Suggested filename** | `docs/WEBHOOKS_REFERENCE.md` |
| **Category** | API / Backend / Payments |
| **Purpose** | Catalog inbound/outbound webhooks, signatures, retries, idempotency (Razorpay et al.). |
| **Business Value** | Payment reliability; partner integrations; fewer duplicate charges. |
| **Intended Audience** | Backend, Payments, SRE, Partners |
| **Priority** | **High** (as payments harden) |
| **Maintenance Frequency** | Every release that touches payments |
| **Dependencies** | PAYMENT_ARCHITECTURE, API, SECURITY, ADR-011 |

**Recommended contents**

1. Inbound vs outbound
2. Event catalog
3. Signature verification
4. Idempotency keys / ProcessedWebhook
5. Retry & DLQ policy
6. Local simulation
7. Troubleshooting
8. References

---

### 3.14 Error Handling Standard

| Field | Value |
| --- | --- |
| **Document Name** | Error Handling Standard |
| **Suggested filename** | `docs/ERROR_HANDLING.md` |
| **Category** | Backend / API |
| **Purpose** | Canonical error envelope, codes, logging, mapping from domain to HTTP. |
| **Business Value** | Consistent clients; better ops; fewer ad-hoc errors. |
| **Intended Audience** | Backend, Frontend, Mobile, QA |
| **Priority** | **Medium** |
| **Maintenance Frequency** | As error codes change |
| **Dependencies** | API, packages/utils error module, OBSERVABILITY, SECURITY |

**Recommended contents**

1. Error envelope schema
2. Code registry
3. HTTP mapping
4. Validation errors (Zod)
5. Logging levels
6. Client handling guidelines
7. Adding a new error code
8. References

---

### 3.15 External Integrations Catalog

| Field | Value |
| --- | --- |
| **Document Name** | External Integrations |
| **Suggested filename** | `docs/EXTERNAL_INTEGRATIONS.md` |
| **Category** | Backend / Infrastructure |
| **Purpose** | Inventory of third parties (Razorpay, maps, SMS, Firebase, Sentry…) with env vars, failover, owners. |
| **Business Value** | Vendor risk clarity; faster incident response when a vendor fails. |
| **Intended Audience** | Backend, SRE, Security, Product |
| **Priority** | **Medium** |
| **Maintenance Frequency** | Quarterly |
| **Dependencies** | ENV, SECURITY, PAYMENT_ARCHITECTURE, CRASH_REPORTING, FEATURE_FLAGS |

**Recommended contents**

1. Integration matrix
2. Per-vendor: purpose, auth, rate limits, stages
3. Failover order
4. Secrets locations
5. Runbook links
6. References

---

### 3.16 Notifications Architecture

| Field | Value |
| --- | --- |
| **Document Name** | Notifications Architecture |
| **Suggested filename** | `docs/NOTIFICATIONS.md` |
| **Category** | Backend / Mobile / Product |
| **Purpose** | Push/SMS/email/in-app notification design, templates, preference center, delivery guarantees. |
| **Business Value** | Core to order lifecycle UX; reduces support tickets. |
| **Intended Audience** | Backend, Mobile, Product, Support |
| **Priority** | **Medium** |
| **Maintenance Frequency** | As notification channels ship |
| **Dependencies** | ORDER_STATE_MACHINE, apps/*, FEATURE_FLAGS, PRIVACY |

**Recommended contents**

1. Channels & priority
2. Event → template map
3. Provider selection
4. User preferences & quiet hours
5. Idempotency & dedupe
6. Observability
7. Stage plan
8. References

---

### 3.17 Support Operations Playbook

| Field | Value |
| --- | --- |
| **Document Name** | Support Operations Playbook |
| **Suggested filename** | `docs/SUPPORT_PLAYBOOK.md` |
| **Category** | Operations / Product / Support |
| **Purpose** | L1/L2 handling of order issues, refunds, cancellations, with system tools and limits. |
| **Business Value** | Lower handle time; correct refunds; consistent customer outcomes. |
| **Intended Audience** | Support Engineers, Product, Backend |
| **Priority** | **Medium** |
| **Maintenance Frequency** | Monthly |
| **Dependencies** | ORDER_STATE_MACHINE, PAYMENT_ARCHITECTURE, apps/support-agent-app, INCIDENT_MANAGEMENT, PRIVACY |

**Recommended contents**

1. Ticket severity
2. Common issue runbooks
3. Tools & permissions
4. Refund policy hooks
5. Escalation to eng
6. Audit requirements
7. References

---

### 3.18 App Internals (Client Architecture)

| Field | Value |
| --- | --- |
| **Document Name** | Client App Internals |
| **Suggested filename** | `docs/apps/APP_INTERNALS.md` |
| **Category** | Mobile / Frontend |
| **Purpose** | Concrete state management, navigation, offline queue, WS integration patterns when apps exist. |
| **Business Value** | Consistent 11-app delivery; less rewrite; faster mobile hiring. |
| **Intended Audience** | Mobile, Frontend, Architects |
| **Priority** | **Medium** (Critical once first app lands) |
| **Maintenance Frequency** | As client stack changes |
| **Dependencies** | APP_ARCHITECTURE, UI_UX_SYSTEM, ADR-004/032, API, OBSERVABILITY/CRASH_REPORTING |

**Recommended contents**

1. Monorepo app package layout
2. Server state vs client state
3. Navigation patterns
4. Auth session storage
5. Offline & retry
6. Realtime subscriptions
7. Feature flags client
8. Testing (Detox/unit)
9. References

---

### 3.19 Localization & Internationalization

| Field | Value |
| --- | --- |
| **Document Name** | Localization Strategy |
| **Suggested filename** | `docs/LOCALIZATION.md` |
| **Category** | Product / Frontend / Mobile |
| **Purpose** | i18n architecture for Indian languages, ICU messages, RTL if any, city-level copy. |
| **Business Value** | Market expansion; legal language requirements; better conversion. |
| **Intended Audience** | Mobile, Frontend, Product, Designers |
| **Priority** | **Medium** |
| **Maintenance Frequency** | As locales ship |
| **Dependencies** | research/LANGUAGE_STRATEGY, UI_UX_SYSTEM, MULTI_CITY_CONFIG, ADR-043 |

**Recommended contents**

1. Locale priority list
2. Message format & tooling
3. Pseudo-loc testing
4. Date/number/currency (paisa) formatting
5. Content ownership
6. Stage plan (English-only MVP vs multi)
7. References

---

### 3.20 Accessibility Standard

| Field | Value |
| --- | --- |
| **Document Name** | Accessibility Standard |
| **Suggested filename** | `docs/ACCESSIBILITY.md` |
| **Category** | UI/UX / Frontend / Mobile |
| **Purpose** | WCAG targets, testing tools, component requirements beyond UI_UX_SYSTEM excerpts. |
| **Business Value** | Inclusive product; reduced legal risk; better UX for all. |
| **Intended Audience** | Designers, Mobile, Frontend, QA |
| **Priority** | **Medium** |
| **Maintenance Frequency** | Quarterly |
| **Dependencies** | UI_UX_SYSTEM, SCREEN_ARCHITECTURE, TESTING_STRATEGY |

**Recommended contents**

1. Target standard (WCAG 2.2 AA)
2. Platform specifics (RN vs web)
3. Component checklist
4. Automated + manual testing
5. Release gate
6. References

---

### 3.21 Secrets Management

| Field | Value |
| --- | --- |
| **Document Name** | Secrets Management |
| **Suggested filename** | `docs/SECRETS_MANAGEMENT.md` |
| **Category** | Security / DevOps |
| **Purpose** | How secrets are created, stored, rotated, injected (local `.env` vs CI vs future Vault). |
| **Business Value** | Prevents credential leaks; supports rotation after incidents. |
| **Intended Audience** | Security, DevOps, Backend |
| **Priority** | **Medium** |
| **Maintenance Frequency** | Quarterly |
| **Dependencies** | ENV, SECURITY, CI_CD_ARCHITECTURE, ON_CALL |

**Recommended contents**

1. Secret inventory
2. Local development rules
3. CI secrets
4. Production target (Vault/KMS)
5. Rotation procedures (`JWT_SECRET`, DB, Redis)
6. Leak response
7. References

---

### 3.22 Container & Image Standards

| Field | Value |
| --- | --- |
| **Document Name** | Container Architecture |
| **Suggested filename** | `docs/CONTAINER_ARCHITECTURE.md` |
| **Category** | Infrastructure / DevOps |
| **Purpose** | Dockerfile patterns, base images, non-root, tags, scanning. |
| **Business Value** | Secure reproducible deploys; smaller images. |
| **Intended Audience** | DevOps, Backend, Security |
| **Priority** | **Medium** |
| **Maintenance Frequency** | As Dockerfiles change |
| **Dependencies** | CI_CD_ARCHITECTURE, SECURITY, DEPLOYMENT_TOPOLOGY |

**Recommended contents**

1. Multi-stage patterns (monolith, ws-gateway)
2. Base image policy
3. Tagging strategy
4. Security scanning
5. Local docker-compose relationship
6. References

---

### 3.23 Network Architecture

| Field | Value |
| --- | --- |
| **Document Name** | Network Architecture |
| **Suggested filename** | `docs/NETWORK_ARCHITECTURE.md` |
| **Category** | Infrastructure / Security |
| **Purpose** | Target VPC, ingress, TLS termination, service communication (when multi-host). |
| **Business Value** | Secure multi-service growth; clear trust boundaries. |
| **Intended Audience** | Platform, Security, SRE |
| **Priority** | **Low** until multi-host prod |
| **Maintenance Frequency** | As architecture changes |
| **Dependencies** | DEPLOYMENT_TOPOLOGY, SECURITY, ADR-018/036 |

---

### 3.24 Open Source / Project Governance

| Field | Value |
| --- | --- |
| **Document Name** | Open Source & Governance |
| **Suggested filename** | `docs/GOVERNANCE.md` + root `LICENSE`, `CODE_OF_CONDUCT.md`, root `SECURITY.md` (disclosure) |
| **Category** | Open Source / Project |
| **Purpose** | License, CoC, contribution governance, security disclosure, ownership (`CODEOWNERS`). |
| **Business Value** | Safe external collaboration; GitHub ecosystem norms; clearer liability. |
| **Intended Audience** | Maintainers, Contributors, Security, Leadership |
| **Priority** | **High** if public/OSS; **Medium** if private |
| **Maintenance Frequency** | Yearly / as policy changes |
| **Dependencies** | CONTRIBUTING, CODEOWNERS, SECURITY |

**Recommended contents**

1. License & IP
2. Code of Conduct
3. Decision rights (ADR process)
4. Security vulnerability disclosure
5. CODEOWNERS explainer
6. Communication channels
7. References

---

### 3.25 Frontend (Web) Architecture

| Field | Value |
| --- | --- |
| **Document Name** | Web Frontend Architecture |
| **Suggested filename** | `docs/FRONTEND_ARCHITECTURE.md` |
| **Category** | Frontend |
| **Purpose** | Vite/React app standards for admin/manager/support/kitchen when built. |
| **Business Value** | Consistent web ops tools; shared auth (BFF) patterns. |
| **Intended Audience** | Frontend, Designers, Backend (BFF) |
| **Priority** | **Medium** when first web app starts |
| **Maintenance Frequency** | As web stack changes |
| **Dependencies** | APP_ARCHITECTURE, UI_UX_SYSTEM, AUTHENTICATION, API |

---

### 3.26 Test Catalog (Stage 1)

| Field | Value |
| --- | --- |
| **Document Name** | Stage 1 Test Catalog |
| **Suggested filename** | `docs/TEST_CATALOG.md` |
| **Category** | Testing / QA |
| **Purpose** | Map actual test files to behaviors; distinguish live coverage from TESTING_STRATEGY aspirations. |
| **Business Value** | Honest quality signal; guides what to write next. |
| **Intended Audience** | QA, Backend, Tech leads |
| **Priority** | **Medium** |
| **Maintenance Frequency** | Every release |
| **Dependencies** | TESTING_STRATEGY, IMPLEMENTATION_STATUS, CI_CD_ARCHITECTURE |

---

### 3.27 Brand & Package Naming

| Field | Value |
| --- | --- |
| **Document Name** | Brand & Package Naming |
| **Suggested filename** | `docs/NAMING.md` |
| **Category** | Project / Engineering Standards |
| **Purpose** | Explain WerOne product name vs `@faltu/*` packages vs historical names. |
| **Business Value** | Reduces onboarding confusion; consistent imports/docs. |
| **Intended Audience** | All engineers |
| **Priority** | **Medium** |
| **Maintenance Frequency** | As packages rename |
| **Dependencies** | MONOREPO, CONTEXT, README |

---

# 4. Duplicate Documents List

| ID | Documents | Type | Recommendation |
| --- | --- | --- | --- |
| D1 | `adr/016-redpanda-event-bus.md` + `adr/030-redpanda-event-bus.md` | Topic duplicate | Mark **016 Superseded by 030**; keep 030 canonical |
| D2 | `adr/017-typesense-search.md` + `adr/029-typesense-product-search.md` | Topic duplicate | Mark **017 Superseded by 029** (or merge) |
| D3 | `adr/003-pnpm-turborepo-monorepo.md` + `adr/033-pnpm-workspaces-monorepo.md` | Topic duplicate | Amend 003 or supersede with 033; document Turborepo status honestly |
| D4 | `adr/001-firebase-websocket.md` + `adr/038-firebase-auth-identity.md` + ADR-020 | Related overlap | Keep 001 Superseded; clarify 038 scope = identity only |
| D5 | `DECISIONS.md` full text vs `adr/*.md` files | Content dual-home | Prefer thin index in DECISIONS **or** thin ADRs — not both long-form |
| D6 | `DISPATCH_ENGINE.md` + `DISPATCH_SCORING_V2.md` | Design overlap | Merge V2 into engine; archive V2 |
| D7 | `DISPATCH_ENGINE.md` + `DELIVERY_MATCHING.md` | Boundary overlap | Explicit ownership split (scoring vs offer lifecycle) |
| D8 | `docs/engineering-review-v2.md` + `docs/audit/engineering-review-v2.md` | Path duplicate | Single home under `audit/` |
| D9 | `engineering-review-v2-implementation.md` + review docs | Process twin | Close & archive under `audit/` |
| D10 | `SEARCH_ARCHITECTURE.md` + `archive/SEARCH_ARCHITECTURE_SPLIT.md` | Historical | Keep archive; banner on live doc |
| D11 | UX research triad in `research/` | Research overlap | Keep synthesis + action plan as entry; raw findings historical |
| D12 | OBSERVABILITY vs fragments in RUNBOOK/SECURITY/SLA | Topic scatter | SSOT = OBSERVABILITY; replace fragments with links |
| D13 | `API.md` troubleshooting vs future global TROUBLESHOOTING | Mild overlap | API keeps API-only; global covers env/runtime |

---

# 5. Documentation Reorganization Plan

## 5.1 Principles

1. **Truth over taxonomy** — label Planned accurately before moving files.
2. **No big-bang moves without link automation** — broken links are worse than flat roots.
3. **Keep high-traffic entry points stable** — README, API, SECURITY, IMPLEMENTATION_STATUS, ONBOARDING, CONTEXT, DECISIONS.
4. **ADRs stay in `adr/`** with stable numbers.
5. **Archive with dates**, never silent deletes.

## 5.2 Phase A — Zero-move hygiene (Week 1–2)

- Normalize status enum in front matter / first 10 lines
- Fix missing dates
- ADR supersession banners (D1–D4)
- Update IMPLEMENTATION_STATUS accuracy table
- Add “No app package yet” banners to all `apps/*` specs
- Back-link OBSERVABILITY from ops docs
- Index new Critical docs as they land

## 5.3 Phase B — Logical groups via index (Week 3–4)

Without moving files, add `docs/README.md` sections:

- **Stage 1 Live**
- **Operate**
- **Domain (Planned)**
- **Clients (Planned)**
- **Research & Archive**

Optional: `docs/tags.md` or YAML `tags:` for filtering later.

## 5.4 Phase C — Physical folders (optional, Week 5–8)

Only after `check-docs` supports moves + redirect stubs:

```text
docs/
  README.md                 # hub
  IMPLEMENTATION_STATUS.md
  CONTEXT.md
  DECISIONS.md
  API.md
  SECURITY.md
  ONBOARDING.md
  architecture/             # system + domain deep-dives
  operations/               # runbook, on-call, DR, observability
  development/              # setup, contributing, CI/CD, testing, release
  security/                 # authn, authz, privacy, compliance (SECURITY may stay root)
  product/                  # PRD, roadmap, flags
  domains/                  # order, payment, inventory, dispatch, …
  clients/                  # apps/*, UI, performance
  adr/
  apps/                     # or merge into clients/
  research/
  archive/
  audit/
  standards/
  scripts/
```

## 5.5 Redirect strategy

For each moved file, leave a 10-line stub at old path:

```markdown
> **Moved:** See [operations/on-call.md](operations/on-call.md).
```

Keep stubs ≥1 major version / 90 days.

---

# 6. Documentation Roadmap

## Phase 0 — Correctness (Days 1–3)

| Task | Owner archetype | Outcome |
| --- | --- | --- |
| Refresh IMPLEMENTATION_STATUS accuracy rows | Docs Eng | Meta-docs match Stage 1 |
| ADR supersession for 016/017/003 | Architect | No dual Accepted decisions |
| Date header on engineering-review implementation | Docs Eng | Audit hygiene |
| Mark DISPATCH_SCORING_V2 relationship | Backend Arch | Clear boundary |

## Phase 1 — Critical ops (Week 1–2)

| Deliverable | Effort | Impact |
| --- | --- | --- |
| `ON_CALL.md` | 1d | Critical |
| `RELEASE_PROCESS.md` | 1d | Critical |
| `CI_CD_ARCHITECTURE.md` | 1d | Critical |
| `DATA_MIGRATION.md` | 1d | Critical |
| `TROUBLESHOOTING.md` | 1–2d | Critical |

## Phase 2 — Security & compliance digests (Week 2–4)

| Deliverable | Effort | Impact |
| --- | --- | --- |
| `AUTHENTICATION.md` | 1d | High |
| `AUTHORIZATION.md` | 1d | High |
| `PRIVACY.md` | 1–2d | High |
| `COMPLIANCE_MATRIX.md` | 1d | High |
| `BACKUP_RESTORE.md` | 1d | High |
| Root `LICENSE` + disclosure `SECURITY.md` (if publishing) | 0.5d | High/Med |

## Phase 3 — Quality & scale (Week 4–6)

| Deliverable | Effort | Impact |
| --- | --- | --- |
| `PERFORMANCE_BUDGET.md` | 1–2d | High |
| `DEPENDENCY_MANAGEMENT.md` | 0.5d | High |
| `WEBHOOKS_REFERENCE.md` | 1d | High |
| `ERROR_HANDLING.md` | 0.5d | Medium |
| `TEST_CATALOG.md` | 1d | Medium |
| `NAMING.md` | 0.5d | Medium |
| Mermaid: Stage 1 order/pay sequence in ORDER + PAYMENT | 0.5d | Medium |

## Phase 4 — Product surfaces (when code starts)

| Trigger | Docs |
| --- | --- |
| First mobile app package | APP_INTERNALS, ACCESSIBILITY, LOCALIZATION |
| First web admin | FRONTEND_ARCHITECTURE |
| Notification worker | NOTIFICATIONS |
| Multi-host prod | NETWORK_ARCHITECTURE, CONTAINER_ARCHITECTURE hardened |

## Phase 5 — Reorganization (optional)

Execute Phase C folder moves with stub redirects + CI link check green.

---

# 7. Documentation Priority Matrix

```text
                         HIGH BUSINESS IMPACT
                                  │
     ON_CALL ●                    │              ● RELEASE_PROCESS
     TROUBLESHOOTING ●            │              ● CI_CD_ARCHITECTURE
     AUTHENTICATION ●             │              ● DATA_MIGRATION
                                  │              ● BACKUP_RESTORE
     COMPLIANCE_MATRIX ●          │              ● PRIVACY
     ADR cleanup ●                │              ● PERFORMANCE_BUDGET
                                  │
   LOW EFFORT ────────────────────┼──────────────────── HIGH EFFORT
                                  │
     NAMING ●                     │              ● APP_INTERNALS
     Date headers ●               │              ● Folder reorganization
     Supersede DISPATCH_V2 ●      │              ● LOCALIZATION
     ERROR_HANDLING ●             │              ● NETWORK_ARCHITECTURE
                                  │
                         LOW BUSINESS IMPACT (near-term)
```

| Priority | Documents |
| --- | --- |
| **Critical** | ON_CALL, RELEASE_PROCESS, CI_CD_ARCHITECTURE, DATA_MIGRATION, TROUBLESHOOTING |
| **High** | AUTHENTICATION, AUTHORIZATION, PRIVACY, COMPLIANCE_MATRIX, BACKUP_RESTORE, PERFORMANCE_BUDGET, DEPENDENCY_MANAGEMENT, WEBHOOKS_REFERENCE, ADR de-dupe, meta-doc accuracy |
| **Medium** | ERROR_HANDLING, EXTERNAL_INTEGRATIONS, NOTIFICATIONS, SUPPORT_PLAYBOOK, APP_INTERNALS, LOCALIZATION, ACCESSIBILITY, SECRETS_MANAGEMENT, CONTAINER_ARCHITECTURE, TEST_CATALOG, NAMING, FRONTEND_ARCHITECTURE, GOVERNANCE |
| **Low** | NETWORK_ARCHITECTURE (pre-prod), deep Planned domain expansions, research rewrites |

---

# 8. Documentation Dependency Map

```text
                    ┌─────────────────────┐
                    │   docs/README.md    │
                    │  (navigation hub)   │
                    └──────────┬──────────┘
           ┌───────────────────┼───────────────────┐
           ▼                   ▼                   ▼
  IMPLEMENTATION_STATUS    ONBOARDING.md        DECISIONS.md
           │                   │                   │
           ▼                   ▼                   ▼
      API.md + openapi      SETUP.md            adr/*
           │                   │
           ├─► AUTHENTICATION ─┼─► AUTHORIZATION
           ├─► ERROR_HANDLING  ENV.md
           └─► WEBHOOKS        MONOREPO.md
                               CONTRIBUTING.md
                                      │
                    ┌─────────────────┼─────────────────┐
                    ▼                 ▼                 ▼
              BACKEND_CANONICAL  DATA_MODEL      OBSERVABILITY
                    │                 │                 │
         ORDER / PAYMENT /      DATA_MIGRATION    RUNBOOK
         INVENTORY domain       BACKUP_RESTORE    ON_CALL
                                                  INCIDENT
                                                  SLA_SLO
                                                  TROUBLESHOOTING
                                                          │
  SECURITY.md ◄── PRIVACY ◄── COMPLIANCE_MATRIX          │
       │                                                  ▼
       └──────── SECRETS ──────── CI_CD ◄──── RELEASE_PROCESS
                                      │
                                      ▼
                              DEPLOYMENT_TOPOLOGY
                              CONTAINER_ARCHITECTURE

  PRD ── ROADMAP ── FEATURE_FLAGS ── AB_TESTING
  UI_UX ── SCREEN ── APP_ARCHITECTURE ── apps/* (Planned)
  ARCHITECTURE ── ECOSYSTEM_* ── domain Planned docs
```

**Critical path for a new backend hire:**
`README` → `ONBOARDING` → `SETUP` → `API` → `BACKEND_CANONICAL` → `MONOREPO` → `ORDER_STATE_MACHINE` / `PAYMENT` → `CONTRIBUTING` → `TESTING_STRATEGY` (Stage 1 parts).

**Critical path for a new on-call:**
`ON_CALL` → `RUNBOOK` → `OBSERVABILITY` → `FAILURE_MODES` → `INCIDENT_MANAGEMENT` → `SLA_SLO` → `TROUBLESHOOTING`.

---

# 9. Recommended Folder Structure

## 9.1 Near-term (recommended default)

Keep flat root + strong index; add missing files at root for discoverability:

```text
docs/
  README.md
  IMPLEMENTATION_STATUS.md
  ONBOARDING.md SETUP.md ENV.md CONTRIBUTING.md MONOREPO.md
  API.md API_CONTRACT_MATRIX.md API_VERSIONING.md openapi.yml
  ARCHITECTURE.md BACKEND_CANONICAL.md DATA_MODEL.md CONTEXT.md DECISIONS.md
  SECURITY.md OBSERVABILITY.md RUNBOOK.md INCIDENT_MANAGEMENT.md SLA_SLO.md
  DISASTER_RECOVERY.md DEPLOYMENT_TOPOLOGY.md
  # NEW (Critical/High)
  ON_CALL.md RELEASE_PROCESS.md CI_CD_ARCHITECTURE.md
  DATA_MIGRATION.md TROUBLESHOOTING.md BACKUP_RESTORE.md
  AUTHENTICATION.md AUTHORIZATION.md PRIVACY.md COMPLIANCE_MATRIX.md
  PERFORMANCE_BUDGET.md DEPENDENCY_MANAGEMENT.md WEBHOOKS_REFERENCE.md
  ERROR_HANDLING.md NAMING.md
  # domain + product + AI (existing)
  apps/ adr/ research/ archive/ audit/ standards/ scripts/
```

## 9.2 Long-term (after link automation)

See §5.4. Prefer **kebab-case** inside subfolders; keep stable entry-point names at root.

## 9.3 Naming conventions

| Kind | Convention | Example |
| --- | --- | --- |
| ADR | `NNN-kebab-topic.md` | `044-prisma-migrate-database-first.md` |
| Living eng doc | `SCREAMING_SNAKE.md` **or** migrate all to kebab under folders | `DATA_MIGRATION.md` |
| App specs | `apps/<name>.md` kebab | `buyer-app.md` |
| Research | `TOPIC_YYYY-MM-DD.md` | keep |
| Archive | original name + optional date | keep |
| Status labels | `Implemented` \| `Partial` \| `Planned` \| `Historical` \| `Superseded` | only these five |

## 9.4 Document template (minimum header)

```markdown
# Title

**Last Updated:** YYYY-MM-DD
**Status: Implemented | Partial | Planned | Historical | Superseded**

> One-line purpose. Link truth hierarchy if runtime-related.
```

---

# Recommendations (consolidated)

## New documents (priority order)

1. `ON_CALL.md`
2. `RELEASE_PROCESS.md`
3. `CI_CD_ARCHITECTURE.md`
4. `DATA_MIGRATION.md`
5. `TROUBLESHOOTING.md`
6. `AUTHENTICATION.md` / `AUTHORIZATION.md`
7. `BACKUP_RESTORE.md`
8. `PRIVACY.md` / `COMPLIANCE_MATRIX.md`
9. `PERFORMANCE_BUDGET.md`
10. `DEPENDENCY_MANAGEMENT.md` / `WEBHOOKS_REFERENCE.md`
11. Medium set: ERROR_HANDLING, NOTIFICATIONS, SUPPORT_PLAYBOOK, APP_INTERNALS, LOCALIZATION, ACCESSIBILITY, SECRETS, CONTAINER, TEST_CATALOG, NAMING, GOVERNANCE

## Consolidation

- Supersede ADR 016→030, 017→029; resolve 003/033
- Merge DISPATCH_SCORING_V2 into DISPATCH_ENGINE
- Single home for engineering-review under `audit/`
- DECISIONS.md → index-only over time

## Organization & navigation

- Split `docs/README.md` into **Live / Operate / Planned / Research**
- Optional folder migration later
- Keep stubs on moves

## Cross-linking

- Every Planned domain doc: link IMPLEMENTATION_STATUS
- Every ops doc: link OBSERVABILITY + ON_CALL
- Every API change: API + openapi + matrix + CHANGELOG

## Automation

- Extend `check-docs.sh`: require Last Updated; require Status enum; fail on broken links (already); optional “Planned docs must say Planned in H1 area”
- Contract checks stay mandatory
- Consider doc ownership in CODEOWNERS per directory

## Diagrams

- Mandate Mermaid for: Stage 1 request path, order state, payment confirm idempotency, deploy pipeline, on-call escalate
- Prefer sequence + state diagrams over prose-only

## Templates

- Already have ADR TEMPLATE + excellence framework
- Add: Runbook section template, Release notes template, Postmortem template (if not in INCIDENT)

---

# Appendix A — Evidence notes

| Fact | Source |
| --- | --- |
| 146 markdown files | `find docs -name '*.md' \| wc -l` |
| ~40.7k lines | `wc -l` over docs |
| Live packages | `@faltu/monolith`, `@faltu/ws-gateway`, order/payment/inventory modules |
| No mobile apps in tree | `apps/` only `backend/*` |
| CI gates | `.github/workflows/ci.yml` typecheck/lint/test/build/contract/docs |
| Deploy | image build/push only; no env promotion doc |
| OBSERVABILITY exists | `docs/OBSERVABILITY.md` 2026-07-25 Partial |
| Mermaid files | ~16 |
| Prior audit incomplete on OBSERVABILITY | `standards/documentation-audit-report.md` listed it missing |

## Appendix B — What not to do

- Do not expand Planned domain encyclopedias before Stage 1 ops docs exist.
- Do not invent runtime behavior in docs that fails contract checks.
- Do not reorganize folders without green `pnpm check:docs`.
- Do not treat app specs as implementation status.

## Appendix C — Success metrics (90 days)

| Metric | Target |
| --- | --- |
| Critical missing docs shipped | 5/5 |
| ADR duplicate topics with Superseded links | 100% |
| Stage 1 onboarding time (clone → first order API) | ≤ 60 minutes documented & verified |
| Doc CI failures from broken links on main | 0 |
| Planned docs without status label | 0 |
| On-call can resolve “API 500” using docs alone | Verified in game day |

---

**Document control**

| Version | Date | Notes |
| --- | --- | --- |
| 1.0 | 2026-07-25 | Full multi-role audit; supersedes gap list in standards/documentation-audit-report.md where conflicting |
| 1.1 | 2026-07-25 | **All roadmap phases executed:** Phase 0 ADR supersession + accuracy; Phase 1–3 Critical/High docs; Phase 4 Planned client/ops docs; Phase 5 nav regroup + engineering-review under `audit/` + LICENSE/SECURITY/CoC. See `docs/README.md` Browse by intent. |
