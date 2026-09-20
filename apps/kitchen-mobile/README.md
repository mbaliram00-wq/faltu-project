# Faltu Kitchen Mobile (Expo)

**Status: Partial** — real KDS: New → Preparing → Ready lanes, prep timers, delay bands, live push.

## Run

```bash
make dev                      # monolith :3000 + ws-gateway :3001
pnpm mint-token kitchen       # store-scoped JWT — the KDS needs storeId
pnpm --filter @faltu/kitchen-mobile start
# or: make kitchen-mobile
```

Physical device (the ws-gateway URL is derived from the API host on :3001):

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/kitchen-mobile start
```

## What it does

- **Board** — lanes New / Preparing / Ready, oldest-first within a lane. Each
  card shows order id, elapsed timer, delay band (icon + label, never colour
  alone), items with dish names, customer modifiers, and exactly one primary
  action (Accept → Start prep → Mark ready).
- **Stock** — low stock first, one-tap +10 restock with per-row progress.
- **Alerts** — unread first, one tap to clear.
- Live push over the ws-gateway with a 20s reconciliation poll; the header strip
  always states Live / Reconnecting / Stale / Offline and the age of the last
  successful load.
- Dark-first, English + Hindi, wide screens get side-by-side lanes.
- JWT, language and sound preference persist locally.

## Store scoping (important)

The kitchen token must carry `storeId` — `pnpm mint-token kitchen` sets it. An
order list is store-filtered server-side, so a token without `storeId` returns
an empty board. `GET /auth/me` now echoes the claim so the app can show which
store it is cooking for.

## Timer honesty

`prepStartedAt` (server-stamped on the first `PICKING` transition) drives the
Preparing timer; before that the card falls back to `createdAt`, so the number
is always a real server timestamp and never a client guess. Delay bands
(8 / 15 / 25 min) are a **display** heuristic — there is no backend
target-ready field yet.

## Toolchain notes

- `metro.config.cjs`, not `.js`: the package is `"type": "module"`, so a `.js`
  Metro config is parsed as ESM and its `require` calls throw before Expo starts.
- `disableHierarchicalLookup` is deliberately **not** set — it breaks pnpm's
  isolated `node_modules` (e.g. `expo-modules-core` from inside `expo`).
- `typescript` is pinned to `~5.6.3` because `@expo/cli` calls the TypeScript 5
  API (`ts.getCurrentDirectory`), which TypeScript 7 does not expose.

Web twin: `apps/kitchen-web` (same KDS rules in `src/lib/kds-board.ts`).
