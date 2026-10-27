# Swiggy tri-app sync map — evidence & faltu receipts

**Status:** Implemented

Maps how Swiggy's three apps (buyer / restaurant partner / delivery executive) stay in sync
through one order lifecycle, and how the same loop is wired in faltu — verified live on
2026-10-20 (monolith + ws-gateway dev stack, seed users, real API calls; receipts below).

## Swiggy evidence

| Source | What it establishes |
| --- | --- |
| [Swiggy Partner App (Play Store)](https://play.google.com/store/apps/details?id=in.swiggy.partnerapp) | Restaurant partner app: manage menu items/photos/prices, receive and manage customer orders, real-time business metrics. |
| [Architecture & design principles behind Swiggy's Delivery Partners app (bytes.swiggy.com, 2019)](https://bytes.swiggy.com/architecture-and-design-principles-behind-the-swiggys-delivery-partners-app-4db1d87a048a) | DE app: React Native UI + native layer for long-running background work; 4–5 h delivery sessions tracking location (GPS/sensors) in background; event-driven pub-sub sync; order lifecycle as a finite state machine. |

Swiggy loop in one line: buyer places order → partner app receives/manages it (accept →
prepare → ready) → system assigns a DE (auto-dispatch) → DE app drives pickup → delivery
with location streamed throughout → buyer follows the order state + rider position live.

## Swiggy stage ↔ faltu wiring ↔ receipt

| Swiggy stage | faltu implementation | Live receipt (2026-10-20) |
| --- | --- | --- |
| Buyer orders, address pinned | `POST /orders` with `deliveryLat/deliveryLng` (persisted on Order) + idempotent checkout/confirm | Order `7edb1f81`/`3f2850d2` created, payment `CONFIRMED` |
| Partner app sees new order | Partner console `GET /orders` (role-scoped board buckets NEW/…/PACKED) | Board listed the fresh order as `PAYMENT_CONFIRMED` seconds after payment |
| Restaurant accepts → prepares | `PATCH /orders/:id/status` `STORE_ACCEPTED→PICKING→PACKING→PACKED` (partner/kitchen ACL, `packages/modules/order/src/access.ts`) | 4 transitions 200; buyer durable notifications "Restaurant accepted", "Preparing your order", "Food is ready" (Notification rows 03:02:09–12) |
| Order events push to buyer | `order.status` broadcast to `user:{buyerId}` via ws-gateway + durable inbox (`apps/backend/monolith/src/order-reactions.ts`) | Notification rows per leg; ws channel asserted by `scripts/demo-e2e.mjs` |
| Auto-assign rider (JIT) | On `PACKED`, order-reaction fires `offerOnReady` → `createOffers` (peak batches through a 500 ms collector with Hungarian solve; off-peak creates offer rows) → `assignOrder` → order `ASSIGNED` | `OrderEvent.actorId='system-batch'` for all three test orders |
| DE app told about the job | `notifyRiderOnAssign` (monolith seam): durable notification + `dispatch.assigned` on `user:{riderId}`; rider app listens (`apps/delivery-mobile/src/useRiderData.ts:1099`) | `WS[riderA] dispatch.assigned {"orderId":"7edb1f81…","notificationId":…}` observed live; DB row "New delivery assigned" |
| DE location stream | `POST /dispatch/location` (rider JWT, 1 ping/5 s guard, Redis `faltu:rider:loc:*` TTL 60 s) | Pings 200; plog 422 when spaced <5 s (expected guard) |
| Buyer live ETA (last mile) | `GET /orders/:id/eta` + `/timeline`: `etaBasis=rider-position`, distance to drop, `riderFix` | `basis=rider-position` 0.44 km, `riderFix` 28.473,77.042 on timeline |
| Pickup → en route | `PICKED_UP`, `IN_TRANSIT` transitions (rider owns assignment) | 200 each; buyer "On the way" notifications |
| Delivery proof (customer OTP) | Rider `POST /orders/:id/delivery-proof/otp` → buyer gets code (durable + ws); rider submits `{type:'OTP',otp}` → hash stored, rider never sees plaintext db value | Buyer row "Delivery code … 6119"; proof `c3c2bd3a` `VERIFIED`; order → `DELIVERED`; `returnWindowMsRemaining` 86,363,392 ms (~24 h) |
| Returns window / COD / re-attempt | Returns module, `/orders/:id/status` `FAILED_DELIVERY→RE_ATTEMPT`, cod endpoints | Out of today's loop (prepaid run); covered by demo-e2e |

## faltu app surfaces in the loop

- **Buyer**: buyer-web/buyer-mobile tracking (OrderTimelinePage — status trail, ETA, rider fix, delivery OTP inbox).
- **Restaurant partner**: `apps/restaurant-web` — order board (buckets, accept/prep/ready), kitchen ticket print, reject/mac flows, rider assignment view (`getDispatchAssignment`), owner hub. Refresh is a 2-min poll + manual refresh (Swiggy pushes via FCM — parity note, not a gap for this stage).
- **Delivery exec**: `apps/delivery-mobile` — socket `dispatch.assigned` → refresh, my-assignments transitions, delivery-proof OTP, COD, live GPS (`backgroundLocation.ts`, foreground + background task).

## Notes & edges observed

- Rider choice is least-load across the seed pool (`DISPATCH_RIDER_POOL`): rider `bbbb` busy → rider `b2b2` gets the job. Test scripts expecting a fixed rider should read the owner from `GET /dispatch/assignments/:orderId`.
- Manual `POST /dispatch/offers` racing the automatic PACKED reaction can double-enqueue the same order into the batch collector: first solve assigns + notifies, second overwrites the row owner and skips its own notify (transition conflict). Harmless for normal flows (reaction fires offer once); recreate by hand-offering an already-auto-assigned order.
- Rider ws channel also mirrors assignment/order events only after the socket subscribes; the durable inbox always has the row (check `Notification` table when debugging).
- Rider background GPS (the delivery half of the Swiggy loop) was fixed and device-proven earlier: commits `871ae21`, `d2e561d`, `2dd382c`, `4b30e21` — foreground + background fix ingestion into the same `/dispatch/location` stream.
