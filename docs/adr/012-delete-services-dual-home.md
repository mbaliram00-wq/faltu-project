# ADR-012: Delete root `services/` dual-home tree

**Status:** Accepted **Date:** 2026-07-09 **Inventory:** [`docs/archive/services-legacy-inventory-2026-07-09.md`](../archive/services-legacy-inventory-2026-07-09.md)

## Context

Root `services/**` was deprecated and not in workspace/Compose/gate, but still held ~116 TS files. Agents and audits often edited or greenticked that tree while Compose ran `apps/backend/*`.

## Decision

1. Delete root `services/` from the working tree (git history retains all files).
2. Document unique modules in the archive inventory for on-demand re-port.
3. Never re-add `services/` to pnpm workspace or Compose.

## Consequences

- **Gain:** Single backend home for agents; dual-home trap closed; audits only see `apps/backend`.
- **Lose:** Some engines existed only under `services/` (batch dispatch, settlement, etc.) — re-port from git when needed; thin `apps/backend` shells may lack that logic until ported.
