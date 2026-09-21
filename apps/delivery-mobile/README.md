# Faltu Delivery Mobile (Expo)

**Status: Partial** — rider work tool: offers, phased active delivery, real GPS ping, history.

## Run

```bash
make dev
pnpm mint-token rider            # rider JWT
pnpm --filter @faltu/delivery-mobile start
# or: make delivery-mobile
```

Physical device (the ws-gateway URL is derived from the API host on :3001):

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/delivery-mobile start
```

## Role boundary

This app records the delivery transitions the rider role owns — `PICKED_UP`,
`IN_TRANSIT`, `DELIVERED`, `FAILED_DELIVERY`, `RETURNED`, `RE_ATTEMPT`. It does
not price orders, assign riders, collect COD, capture proof of delivery or
compute payouts.

## What it does

- **Delivery** (home) — the active delivery owns the screen: status + elapsed,
  a real progress timeline, destination, items, and **one** primary action
  pinned in thumb reach. With no active delivery it shows availability and
  waits rather than filling space.
- **Offers** — each offer carries the server's own expiry, so the countdown is
  real. Accept is the dominant control; an expired offer cannot be accepted.
- **History** — completed, failed and returned deliveries.
- **Alerts** / **Profile** — notifications, vehicle, welfare, support.

## Phases are derived, arrival is local

`TO_PICKUP → AT_PICKUP → TO_CUSTOMER → AT_CUSTOMER` is computed from the real
order status plus two **local** waypoints the rider marks ("I'm at the store",
"I'm at the customer"). A waypoint changes the next action and the timeline; it
never writes an order status. Every server transition goes through a
confirmation sheet that states the consequence.

## Location is real or absent

The ping loop (`POST /dispatch/location`, 15s, matching the server's cadence)
runs only while the rider is online **and** holding a usable fix. A stale or
missing fix is never sent — the last thing dispatch needs is a made-up position.
The header states `Location live / Locating / Stale / Off / Denied / No location`
and offers `Enable location` or `Retry` as the way out.

The hardware is behind an injectable provider (`src/infrastructure/locationProvider.ts`),
so a different GPS module or a handheld vendor changes one file.

## Backend-blocked (not faked)

| Gap | Evidence |
|---|---|
| Online / off duty | No endpoint records a rider as available. Availability is a **device** setting and the UI says so. |
| Rider earnings | `GET /payouts/earnings/me` exists in the monolith but is **not exposed in `@faltu/api-client`**. The app shows no rupee figure; the order total is what the customer paid, not what the rider earns. |
| COD collection | No field or endpoint |
| Proof of delivery (OTP / photo / signature) | No endpoint |
| Failed-delivery reason code | `transitionOrderStatus(id, status)` accepts no reason |
| Per-order ETA / distance | Not on `Order` or `DispatchAssignment`; the app shows **elapsed** time, never a promised ETA |
| Customer address / phone | The order read returns neither, so customer navigation is disabled with an explanation |
| Turn-by-turn navigation | No nav SDK; one-tap **external** map search by address (store address only) |
| Notification deep links | Notifications carry no route field |

## API/type mismatch found

The order read returns `buyerId` while `@faltu/api-client`'s `Order` declares
`userId`. The app reads both.

## Toolchain notes

- `metro.config.cjs`, not `.js`: the package is `"type": "module"`, so a `.js`
  Metro config is parsed as ESM and its `require` calls throw before Expo starts.
- `disableHierarchicalLookup` is deliberately **not** set — it breaks pnpm's
  isolated `node_modules`.
- `typescript` is pinned to `~5.6.3` because `@expo/cli` calls the TypeScript 5
  API (`ts.getCurrentDirectory`), which TypeScript 7 does not expose.

Domain logic (`apps/delivery-app`) is a separate, tested TS shell; this app
reimplements the phase rules in `src/lib/delivery.ts` because the two apps
cannot import each other.

Web twin: `apps/rider-web`.
