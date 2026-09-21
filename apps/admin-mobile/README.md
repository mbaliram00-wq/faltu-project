# Faltu Admin Mobile (Expo)

**Status: Partial** — system-wide control plane: incidents, system health, order audit, gated mutations, configuration.

## Run

```bash
make dev                       # monolith :3000 + ws-gateway :3001
pnpm mint-token admin
pnpm --filter @faltu/admin-mobile start
# or: make admin-mobile
```

Physical device (the ws-gateway URL is derived from the API host on :3001):

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/admin-mobile start
```

## Scope boundary

This console is **system-wide administration + operations + configuration**.
Single-facility operations belong to Manager, owned-store management to Partner,
ticket lookup to Support. The header carries a persistent `Scope: GLOBAL` badge
and facility-scoped actions are labelled as such — the boundary is stated, not
blurred.

## What it does

- **Home** — incidents first, then system health, then queues requiring action,
  then operations, then recent activity. Calm when healthy; critical leads.
- **Orders** — dense status-filtered list; detail pairs CURRENT STATE with the
  authoritative **event timeline** (`OrderEvent`), classifying normal moves vs
  failures, retries, reversals and human interventions.
- **Dispatch** — packed backlog, per-order assignment, rider load.
- **Config** — feature flags, cities, promos with typed controls (never raw JSON),
  each row stating its scope.
- **Queues** — returns to review, refundable payments, notifications.
- **System** — service probes, surge zones, facility search, inventory lookup.

## Every privileged action is gated

There is no code path that fires a mutating request straight from a tap. Screens
call `actions.request(kind, target, exec)`, which opens a confirmation sheet
showing TARGET → CURRENT STATE → PROPOSED → CONSEQUENCE. Only `confirm()`
executes. The sheet stays open through the request and reports the real outcome
(including an explicit *unknown* when a timeout means we cannot know), then the
console re-reads server truth rather than assuming the action landed.

Action wording and friction live in `src/lib/action-safety.ts` (pure, tested) —
the canonical twin of `apps/admin-web/src/lib/action-safety.ts`.

## Health is derived, never invented

`src/lib/health.ts` raises incidents only from data the backend actually
returns: `/readyz`, ws-gateway `/health`, `/ops/metrics`, `/ops/alerts`. The
45/120-minute breach thresholds and the surge warn level are **display
heuristics**, documented as such.

There is no backend incident, fraud, DLQ, audit-log or global-search entity, so
this console does not pretend to have one. Those remain unbuilt rather than
faked.

## Toolchain notes

- `metro.config.cjs`, not `.js`: the package is `"type": "module"`, so a `.js`
  Metro config is parsed as ESM and its `require` calls throw before Expo starts.
- `disableHierarchicalLookup` is deliberately **not** set — it breaks pnpm's
  isolated `node_modules`.
- `typescript` is pinned to `~5.6.3` because `@expo/cli` calls the TypeScript 5
  API (`ts.getCurrentDirectory`), which TypeScript 7 does not expose.

Web twin: `apps/admin-web`.
