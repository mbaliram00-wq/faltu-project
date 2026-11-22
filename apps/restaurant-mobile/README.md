# Faltu Partner — partner/manager console

**Status:** Partial

Restaurant partner surface (accept/prep/ready + menu + intake). Separate from kitchen staff (`kitchen-mobile`) and grocery partner (`dark-store-mobile`).

## Run

```bash
pnpm --filter @faltu/restaurant-mobile start
# or: make restaurant-mobile
```

Mint a partner opaque session token scoped to a **cuisine** store:

```bash
pnpm mint-token partner
```

Paste the opaque session token on first launch. Stored on device only.

**Login (primary):** Swiggy Partner-style phone + SMS OTP — registered restaurant number → `POST /auth/otp/send` → 6-digit OTP → `POST /auth/otp/verify` (partner role; role comes from the DB user, never the client). Local dev without an SMS webhook: set `SMS_WEBHOOK_URL` to a receiver and read the code it logs. opaque session token paste stays as a dev/CI fallback card.

**Sign-in screen (Swiggy parity):** the auth screen mirrors the live Swiggy partner console (`src/auth-screen.tsx`, tokens + copy in `src/auth-copy.ts`) — wordmark + headline over the dark surface, a white "Get Started" card (radius 20, title 24px `#2a3a50`), the identifier field (radius 16, 56px), a full-width "Continue" (radius 5, 46px) that stays grey until the number is valid, the terms line, the 3-step panel and the "documents handy" list. The OTP stage shows the server-driven policy (code length, expiry, attempts left) and errors render inline under the field.

## Screens

- **Home** — store name + rating, Pause/Resume intake, attention KPIs (new / delayed / 86'd), priority card with one CTA, live chips, Owner's Hub report (range shortcuts Today / 7 / 30 days; trailing sales/orders/cancelled + avg order value, deltas vs the previous equal window, per-day bars for this window vs the previous one, today by hour bars).
- **Orders** — search by id or item, filter chips with live counts (All / Needs action / Preparing / Ready / Done / Delayed), expandable card with veg dots per line, modifiers + timeline, copy order id, CTA countdown (prep target, else store SLA `+` over), sticky new-orders tray, refuse with reason codes (refusal only offered before the kitchen starts moving; **Item unavailable** asks which dishes can't be cooked and 86s them server-side).
- **Menu** — search, category chips, add dish, edit (price / description / image URL), 86 toggle via `Product.listed` (hidden rows included so they can be restored), **Restock all** when anything is 86'd — 86 is manual, nothing returns automatically at open.
- **More** — account, feedback (store rating + recent order ratings), statements (weekly settlements), outlet switch, alerts (new-order sound mute + push status), live status, theme, sign out.

The header shows the current outlet with an `N/M online` pill; tap it to switch when the account has multiple outlets. Each outlet row carries its own open/paused state.

## Order labels (display-only)

| Screen | Server | CTA |
|---|---|---|
| New | `PAYMENT_CONFIRMED` | Accept → `STORE_ACCEPTED` |
| Accepted | `STORE_ACCEPTED` | Start preparing → `PICKING` |
| Preparing | `PICKING` / `PACKING` | Mark ready → `PACKED` |
| Ready | `PACKED` | none (rider delivers) |
| Handed off | `ASSIGNED` / `PICKED_UP` / `IN_TRANSIT` | none |
| Completed | `DELIVERED` | none |
| Cancelled | `CANCELLED` | none |

Server owns the state machine. `PREPARING` is a label for `PICKING`/`PACKING`, never a new enum value (ADR-002/010).

## Order alerts

- **Foreground ringer** (`src/ringer.ts`): loops a bundled two-tone chime while any paid order waits for acceptance and the app is active. Stops on tap-to-silence, accept/decline, or backgrounding. Mute toggle lives in More → Alerts and persists on device (`faltu_restaurant_alerts`).
- **Push** (`src/push.ts`): registers the FCM device token with the backend (`PUT /notifications/devices`) and refreshes the board on delivery/tap, deduplicated by order id.
- **Degraded modes** (all keep the board usable):
  - permission denied → no push; the ringer still rings while the app is open.
  - simulator/web, or a native build without FCM credentials → registration reports `unavailable`/`Not configured` in More; foreground ringer unaffected.
  - offline → nothing is lost: resume or WebSocket reconnect reloads the board.
  - stale board → load aborts if `GET /orders` fails, so a refresh may show the previous orders until the next successful poll (60s) or resume.
  - OS restrictions (silent mode, battery savers, notifications off at the system level) can suppress sound/push; the board remains the source of truth.

## Printing (KOT-lite)

- **Kitchen ticket** — any order card expands to a **Print / share ticket** action: `expo-print` opens the OS print dialog (incl. Save-as-PDF); when the device has no print service the ticket is rendered to PDF and offered via the share sheet.
- **No direct printer SDK in v1** — Bluetooth/Wi-Fi discovery, ESC/POS and paper-size control are out of scope; printing goes through the OS print stack. Web parity: the kitchen console prints a ticket popup through the browser print dialog.
- Reprint is always available and independent of order state (no server call).
- **Before claiming printer support:** pilot on a real printer — verify the Android print service (or AirPlay/AirPrint), paper width and legibility, then record model/driver/issues for the later direct-printer work.

## Scope notes

- No grocery picker/catalog flows — that is `dark-store-mobile`.
- No kitchen prep board — that is `kitchen-mobile`.
- No design-tokens JSON, mock scenarios, or web twin in v1.
