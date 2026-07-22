# Legacy Services Inventory

**Last Updated:** 2026-07-09

> This file documents the legacy `services/**` tree that was removed from the working tree on 2026-07-09. The dual-home
> layout (`services/` + `apps/backend/`) confused agents and humans alike. All HTTP services now live canonically under
> `apps/backend/*`.

**Status:** Removed from working tree. Recoverable from git history.

**Reason for removal:** Dual-home agent trap — agents and developers could create services in either `services/` or
`apps/backend/`, causing split-brain routing, duplicate implementations, and import confusion.

**Canonical source:** `docs/BACKEND_CANONICAL.md` — single backend tree law.

## Migration History

The legacy `services/` tree held ~116 TypeScript files across multiple engine directories (batch dispatch, settlement,
order processing, etc.) before removal. These files were dual-homed with `apps/backend/*` — agents and audits could edit
either tree while the runtime only compiled `apps/backend/*`. The tree was removed in full on 2026-07-09. Recover
individual modules from git history on demand (see ADR-012 for rationale).

## Recovery

If a future contributor adds services under `services/`, revert them to `apps/backend/*` following the pattern in
`BACKEND_CANONICAL.md`. Do not create a new `services/` directory.
