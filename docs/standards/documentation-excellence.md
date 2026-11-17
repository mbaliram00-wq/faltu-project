# Enterprise Documentation Excellence Framework

**Last Updated:** 2026-11-17
**Status: Implemented**

> Normative documentation standard. See [README.md](./README.md).


**Effective:** 2026-07-24
**Applies to:** All project documentation under `docs/`, root `README.md`, and package-level READMEs
**Specializations:**

| Domain | Standard |
| --- | --- |
| All documents | This framework + [documentation-quality.md](./documentation-quality.md) |
| Public HTTP APIs | [api-documentation.md](./api-documentation.md) |
| Workspace modules / packages | [module-documentation.md](./module-documentation.md) · [../modules/](../modules/) |
| Architecture decisions | [adr/TEMPLATE.md](../adr/TEMPLATE.md) |

---

## Mission

Treat documentation as a **first-class engineering artifact**, not a by-product of development.

Continuously improve every document until it becomes the single, authoritative source of truth for its subject. Documentation must evolve in lockstep with the codebase, architecture, infrastructure, APIs, and operational practices throughout the software lifecycle.

**Objectives:**

- Minimize ambiguity
- Accelerate onboarding
- Reduce support overhead
- Preserve institutional knowledge
- Improve collaboration
- Enable confident implementation, operation, maintenance, troubleshooting, and evolution

A developer, architect, operator, or contributor should be able to understand and work with the system using the documentation alone.

---

## Core Philosophy

Documentation explains more than implementation. It communicates:

| Question | Content |
| --- | --- |
| **What** | What the system (or subject) does |
| **Why** | Why it exists; why decisions were made |
| **How** | How it works and how to use it correctly |
| **When** | When to use each feature or procedure |
| **Where** | Where each component belongs |
| **Who** | Who maintains it |
| **Assumptions** | What is taken as given |
| **Constraints** | Hard limits (tech, legal, ops) |
| **Risks** | What can go wrong |
| **Limitations** | What it does not do |
| **Evolution** | How it is expected to change |

Documentation preserves engineering knowledge. It does not merely restate code.

---

## Documentation Principles

Every document must be:

| Principle | Meaning |
| --- | --- |
| **Accurate** | Matches current implementation and config |
| **Complete** | Covers the subject without requiring tribal knowledge |
| **Correct** | Technically and logically sound |
| **Clear** | Unambiguous language and structure |
| **Consistent** | Same terms, formats, and patterns as the rest of the set |
| **Concise** | No filler, marketing, or needless repetition |
| **Comprehensive** | Depth appropriate to the audience and risk |
| **Discoverable** | Linked from the index; titled and headed for search |
| **Actionable** | Enables the reader to do something successfully |
| **Maintainable** | Easy to update when code changes |
| **Modular** | One primary subject per document; link instead of duplicate |
| **Traceable** | Decisions link to ADRs, issues, or code paths |
| **Versioned** | Last updated date; changelog when user-facing |
| **Reviewable** | Structured for technical and editorial review |
| **Testable** | Examples and procedures can be verified |
| **Production-Ready** | Safe for real environments when describing ops |
| **Enterprise-Ready** | Usable by teams of varying experience |
| **Future-Proof** | Distinguishes stable vs planned; records deprecations |

**Hard rule:** Documentation must always reflect the current implementation and must never intentionally diverge from reality. Target-state content is allowed only when **explicitly labeled** (e.g. Planned, Stage 2+, Design proposal).

---

## Document Status Labels

Every non-trivial document should state its relationship to the codebase near the top:

| Label | Meaning |
| --- | --- |
| **Implemented** | Describes live behavior in this repo today |
| **Partial** | Mix of live and planned; sections labeled |
| **Planned** | Target design; not runtime contract |
| **Historical** | True for a past phase; kept for context |
| **Superseded** | Replaced by another document (link it) |

Use callouts:

```markdown
> **Status: Implemented (Stage 1)** — matches `apps/backend/monolith` as of YYYY-MM-DD.

> **Status: Planned** — not enforced by the Stage 1 monolith. Live contract: [API.md](../API.md).
```

---

## Information Architecture

Organize from high-level concepts to implementation detail. **Include only sections relevant to the document.** Never leave empty placeholders.

### Recommended sections (omit when N/A)

1. Executive Summary
2. Overview
3. Purpose
4. Scope
5. Audience
6. Context
7. Architecture
8. Design Decisions
9. Components
10. Responsibilities
11. Dependencies
12. Workflows
13. Data Flow
14. Configuration
15. Installation
16. Usage
17. Examples
18. API Reference
19. Security
20. Performance
21. Scalability
22. Reliability
23. Operations
24. Deployment
25. Monitoring
26. Logging
27. Maintenance
28. Troubleshooting
29. FAQ
30. Known Limitations
31. Future Improvements
32. References
33. Glossary
34. Changelog

Each section must have a clear purpose and contribute to understanding.

### Document taxonomy (Faltu)

| Kind | Location | Authority |
| --- | --- | --- |
| Navigation index | `docs/README.md` | Map of the set |
| Live API contract | `docs/API.md`, `docs/openapi.yml` | HTTP surface truth |
| Implementation vs plan | `docs/IMPLEMENTATION_STATUS.md` | What is live |
| System architecture | `docs/ARCHITECTURE.md` | Target + Stage 1 callouts |
| Decisions | `docs/adr/*`, `docs/DECISIONS.md` | Why |
| Setup / ops | `SETUP.md`, `RUNBOOK.md`, `ENV.md` | How to run and operate |
| Product / roadmap | `PRD.md`, `ROADMAP.md` | Intent, not runtime contract |
| Standards | `docs/standards/*` | How we write docs and APIs |
| Research / archive | `docs/research/`, `docs/archive/` | Non-authoritative for runtime |

---

## Content Quality

Every document should:

- Explain **what, why, how, when, where, and who** where applicable
- Define assumptions, dependencies, constraints, limitations, and prerequisites
- Explain architectural decisions with rationale
- Document significant trade-offs and rejected alternatives where appropriate
- Cover normal workflows, exceptional cases, failure scenarios, recovery, and ops
- Clearly distinguish **stable / experimental / deprecated / optional / recommended / mandatory**

Avoid speculation, silent assumptions, and implementation noise that does not help the reader.

---

## Writing Standards

**Use:**

- Active voice
- Precise, consistent terminology
- Descriptive headings
- Logical progression
- Short, focused paragraphs
- Implementation-focused explanations

**Avoid:**

- Marketing language
- Ambiguous wording
- Redundant explanations
- Unexplained acronyms
- Internal jargon without context
- Unnecessary repetition

Every sentence should improve understanding.

### Callout conventions

| Callout | Use |
| --- | --- |
| **Note** | Supplementary context |
| **Tip** | Best practice |
| **Warning** | Risk of data loss or incorrect behavior |
| **Important** | Must not miss |
| **Best Practice** | Recommended approach |
| **Status** | Implemented / Partial / Planned |

---

## Visual Communication

Use diagrams only when they improve clarity.

**Allowed types:** architecture, component, sequence, flowchart, state, data flow, deployment, ER, infrastructure, decision tree, timeline, comparison tables.

Visuals must match the **current** implementation (or be labeled Planned) and stay synchronized when the system changes.

Prefer Mermaid in Markdown for maintainability.

---

## Practical Guidance

Where applicable, include:

- Installation, configuration, environment variables
- Setup and common workflows
- Usage, code, API, and CLI examples
- Best practices and operational guidelines
- Migration, upgrade, and rollback procedures
- Troubleshooting and recovery

Examples must be realistic, production-oriented, copy-paste ready, and aligned with the documented implementation.

---

## Consistency Standards

Standardize across the documentation ecosystem:

- Terminology (prefer [CONTEXT.md](../CONTEXT.md) for domain language)
- Naming conventions
- Markdown formatting and heading hierarchy
- Writing style
- Code formatting in fences
- Tables and diagrams
- Cross-references (relative links)
- File organization under `docs/`

Readers should experience one cohesive documentation system.

---

## Documentation Lifecycle

Documentation is never “finished.”

When implementation changes:

1. Update affected documents
2. Remove obsolete information
3. Add docs for new functionality
4. Revise examples and diagrams
5. Verify related documents remain consistent
6. Record significant user-facing changes (changelog)
7. Review terminology and cross-references
8. Run automated checks where available:

```bash
pnpm check:api-contract   # API surface sync
pnpm check:docs           # docs hygiene + API contract
```


### Canonical ownership and supersession

- Keep one canonical document for each subject. Indexes, onboarding paths and role guides should link to it instead of copying its detailed contract.
- State the owning domain or responsible role for high-risk operational, security, financial and API documentation. Do not invent an individual owner when none has been assigned.
- A dated audit is an evidence snapshot for its reviewed commit and date. It is not a permanent source of truth and must name its reviewed ref, scope and verification limits.
- When a document is replaced, mark it **Superseded**, link the replacement and explain what changed. Preserve historical evidence when it supports a decision, incident or audit trail.
- Before archiving or deleting a document, inspect inbound links and preserve decisions or operational evidence that remain relevant.
- Do not update a document's date merely to make it look current. Reconcile its claims against source, configuration or an executed procedure first.
- Keep proposals and research labeled as such. A roadmap checkbox, package, route, screen or pull request is not proof of an implemented capability.
- When a behavior surface changes, update the canonical documentation in the same pull request and run the relevant source-aware check.
- Prefer removing duplicated prose and linking to the canonical source over creating another parallel standard, checklist or audit report.

---

## Review Process

Before treating a document as published, perform these passes as appropriate:

1. **Technical accuracy** — matches code/config
2. **Architecture** — boundaries and decisions sound
3. **Documentation quality** — this framework
4. **Consistency** — terms, links, status labels
5. **Security** — no secrets; correct auth/threat notes
6. **Operational** — runbooks and recovery usable
7. **Readability** — onboarding-friendly
8. **Maintainability** — modular, no stale duplication

Continue refining until no meaningful improvements remain for the document’s purpose.

---

## Definition of Done

A document is complete only when it:

- [ ] Reflects the current implementation (or is labeled Planned/Historical)
- [ ] Is technically accurate and internally consistent
- [ ] Explains both implementation and rationale
- [ ] Covers relevant workflows, edge cases, and operational scenarios
- [ ] Documents assumptions, constraints, dependencies, and limitations
- [ ] Includes practical examples where they improve understanding
- [ ] Uses diagrams only when they increase clarity
- [ ] Supports new contributors and experienced engineers
- [ ] Contains no outdated, contradictory, redundant, or placeholder content
- [ ] Is easy to maintain as the project evolves
- [ ] Serves as the definitive long-term reference for its subject
- [ ] Meets production-grade and enterprise documentation standards

If any criterion fails, continue refining until the document achieves documentation excellence.

---

## Faltu enforcement

| Mechanism | Role |
| --- | --- |
| This framework | Normative standard for all docs |
| [api-documentation.md](./api-documentation.md) | Public API reference rules |
| `pnpm check:api-contract` | Blocks gate if API docs diverge from routes |
| `pnpm check:docs` | Link/fence hygiene + **Status labels** + API contract + truth docs |
| Status labels | Required in first 40 lines of `docs/*.md`, `docs/apps/*.md`, `docs/standards/*.md` |
| [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md) | Bridge between target architecture and live code |
| PR review | Reviewers reject docs that invent live endpoints or hide Planned status |

**Owner:** authors of the change. Docs updates ship in the **same PR** as the behavior they describe.

**Status label format (required):**

```markdown
**Status: Implemented | Partial | Planned | Historical**
```

---

## Continuous improvement loop (Faltu)

Documentation excellence is operational, not aspirational. Run this loop whenever you touch code or docs:

```text
1. Discover   — IMPLEMENTATION_STATUS + code (routes, env, seed)
2. Align      — API.md / openapi / matrix / seed-ids match handlers
3. Label      — Status: Implemented | Partial | Planned | Historical
4. Prove      — pnpm verify  (includes check:api-contract + check:docs)
5. Record     — CHANGELOG for user-facing contract changes
6. Repeat
```

### Stage 1 truth sources (do not invent live behavior)

| Subject | Authoritative source |
| --- | --- |
| HTTP surface | [API.md](../API.md), [openapi.yml](../openapi.yml), Express mounts |
| Live vs planned | [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md) |
| Backend layout | [BACKEND_CANONICAL.md](../BACKEND_CANONICAL.md), [MONOREPO.md](../MONOREPO.md) |
| Demo data IDs | `packages/db/prisma/seed-ids.ts` + seed |
| Env runtime | `packages/utils/src/env.ts` + [ENV.md](../ENV.md) Stage 1 table |
| Onboarding path | [ONBOARDING.md](../ONBOARDING.md) |

### Anti-patterns (reject in review)

- Documenting `/v1/*` as live without Status: Planned
- Seed or example UUIDs that fail Zod `.uuid()`
- Claiming “8 modules” or multi-service ports as Stage 1 runtime
- Success envelopes / RFC 9457 / Firebase Auth as current monolith behavior
- Placeholders (“TBD”, empty sections)
- Marketing language instead of operational facts

### Full verification

```bash
pnpm verify
# equivalent: pnpm verify
```

CI runs `check:api-contract` and `check:docs` on every PR (see `.github/workflows/ci.yml`).
