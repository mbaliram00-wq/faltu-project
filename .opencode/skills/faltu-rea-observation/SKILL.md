---
name: faltu-rea-observation
description: Use only for an authorized Faltu competitive research task about observable Swiggy search, checkout, tracking, picker, restaurant, rider or support flows; demand dated evidence, REA runtime gates and measured adapt/test/ignore decisions.
---

# Faltu authorized marketplace observation

The REA researcher owns observation; Product Architect chooses adaptations. This skill does not authorize REA installation, tool invocation or private-system analysis. Read AGENTS.md and docs/research/REA_HARNESS.md before starting.

## Authorization and runtime gate

1. Identify the exact question, flow, public source or consented account, access authority, observation date, locality, app/web version and device/OS if available.
2. Prefer public documentation, visible permitted interactions and consented captures. No bypass of authentication/protections, private traffic interception, proprietary APK/source extraction, secrets, PII or copied branding.
3. Before running REA: confirm the intended MCP client, enabled state, local Node version compatible with its pinned REA version, source/license review, installed tool discovery, handshake and an owned-artifact smoke test. Repository config alone proves none of these.
4. Require explicit authorization for each target. If unavailable, mark REA NOT RUN and use public sources only. Never invent Evidence IDs or pretend to have a device session.

## Repository-specific REA gate

At this revision `opencode.json` contains a pinned `rea-agents@6.10.1` MCP entry with `enabled: false`, while `.mcp.json` does not auto-start REA. `docs/research/REA_HARNESS.md` records REA 6.10.1 requiring Node `^22.23.4 || ^24.22.1 || >=26.12.1`; Faltu's broader `>=24.3.0` Node engine policy is not sufficient. In particular, Node `26.7.0` would be incompatible. Verify the installed version, same-shell runtime, client handshake, tool discovery and explicit target permission before any REA call. Do not enable the MCP entry to satisfy a documentation check.

Use the existing evidence register in `docs/research/swiggy-ecosystem/`. Record dated UI/version observations or dated public disclosures, not inferred private topology. Keep research separate from implementation until the coordinator assigns distinct writers and review seams.

## Research ledger

Record a dated URL or permitted capture reference, version/build, steps, locality and results for each claim. Label:
- Observed: reproducible visible behavior.
- Publicly documented: direct dated publication.
- Inferred: plausible interpretation, not established fact.
- Unknown: hidden backend, algorithms, topology or private metrics.

Include loading, no results, offline, retry, permissions, payment failure, cancellations and refund issues when verifiably observable. Historical Swiggy engineering articles are not proof of its current private architecture.

## Faltu decision

Compare to live Faltu routes/code/tests at exact SHA plus docs/IMPLEMENTATION_STATUS.md and docs/research/swiggy-ecosystem evidence. Restrict to grocery/quick commerce and restaurant delivery. For each candidate record: Adopt / Small test / Ignore; customer and partner/rider impact; measurable KPI/baseline; build and recurring cost; reliability/security risk; smallest reversible experiment and verification owner.

Do not introduce new microservices, paid vendors or ML purely because of a competitor. Handoff lists source/version/evidence, labels, unknowns, recommended owners, decision and explicit unavailable REA/runtime verification.
