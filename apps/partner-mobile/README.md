# Faltu Partner Mobile (Expo)

**Status: Partial** — merchant operations console: order queue, acceptance, stock, store analytics.

## Run

```bash
make dev
pnpm mint-token partner          # store-scoped partner JWT
pnpm --filter @faltu/partner-mobile start
# or: make partner-mobile
```

Physical device (the ws-gateway URL is derived from the API host on :3001):

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/partner-mobile start
```

## Role boundary

This console is the **merchant's own store**. It accepts orders and manages
stock. Picking, packing and rider assignment belong to the Picker, Kitchen and
Dispatch surfaces even though the backend role matrix also permits them here;
platform-wide control belongs to Admin. The header always names the store so
data is never ambiguous.

## What it does

- **Home** — store identity, then **Action required** derived from real data
  (orders awaiting acceptance, returns to complete, late orders, out-of-stock
  items), then today's operational snapshot, then recent orders. When there is
  nothing to do it collapses to one calm line.
- **Orders** — lanes New / Active / Completed from real statuses; card shows
  reference, live age, status, item count and value; detail shows the items
  with real dish names and modifiers, the customer note, operational state and
  the authoritative event history. On a wide screen the queue and the detail sit
  side by side, so an order can be inspected without losing the list.
- **Menu** — catalogue search plus stock banding (out / low / in), one-tap
  restock at +10 or +50, and a bulk selection mode that appears only when items
  actually need restocking. Says plainly that item editing is not in the partner
  API.
- **Analytics** — Today / 7 days / 30 days, each labelled CURRENT or HISTORICAL,
  with a per-day series that shows empty days rather than compressing them.
  Clearly labelled as derived on-device from loaded orders, not a reporting
  endpoint. No trend is claimed that the loaded window cannot support.
- **Account** — store facts, notifications, support with context pre-filled.

## Every order action is gated

No code path fires a mutating request straight from a tap. Screens call
`actions.request(kind, target, exec)`, which opens a confirmation sheet showing
TARGET → CURRENT STATE → PROPOSED → CONSEQUENCE. Only `confirm()` executes. The
sheet stays open through the request, reports the real outcome (including an
explicit *unknown* when a timeout means we cannot know), and the console
re-reads server truth rather than assuming the action landed.

Wording and friction live in `src/lib/action-safety.ts` (pure, tested).

## Backend-blocked (not faked)

| Gap | Evidence |
|---|---|
| Store open/pause/close control | No write endpoint; `Store.openNow` is read-only and absent from the seed store |
| Product / category / modifier editing | Catalog routes expose no POST/PATCH/DELETE |
| Availability toggle | Only stock *quantity* is writable (`POST /inventory/:storeId/:productId/restock`) |
| Partner analytics | No reporting endpoint |
| Multi-outlet switching | A single `storeId` claim on the token |
| Supply orders, settlements | `/supplier/orders` and `/supplier/statements` return 404 for every role |
| Dispatch queue / assignment | `/dispatch/*` returns 403 for the `store` role |
| Notification deep links | Notifications carry no route field |

The removed Dispatch / Supply / Settlements tabs called endpoints this role
cannot reach (403 / 404) and swallowed the errors; they are gone rather than
left as dead UI.

## Token note

The partner role is signed as `role: "partner"` (`pnpm mint-token partner`).
`POST /auth/dev-login` does **not** accept `partner` in its role allowlist, so
a dev-login `store` token is not recognised by the order access rules and
returns an empty order list. Use `mint-token partner` with the monolith's
`JWT_SECRET`.

## Toolchain notes

- `metro.config.cjs`, not `.js`: the package is `"type": "module"`, so a `.js`
  Metro config is parsed as ESM and its `require` calls throw before Expo starts.
- `disableHierarchicalLookup` is deliberately **not** set — it breaks pnpm's
  isolated `node_modules`.
- `typescript` is pinned to `~5.6.3` because `@expo/cli` calls the TypeScript 5
  API (`ts.getCurrentDirectory`), which TypeScript 7 does not expose.

Web twin: `apps/partner-web`.
