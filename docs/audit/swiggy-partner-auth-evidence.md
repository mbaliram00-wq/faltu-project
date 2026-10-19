# Swiggy restaurant partner app — authentication evidence & Faltu mapping

**Status:** Historical — evidence-backed auth reference, 2026-10-19.

## How Swiggy's partner app authenticates (with evidence)

| Aspect | Evidence |
| --- | --- |
| Phone-first, no app passwords for restaurant owners | App Store listing "Swiggy Owner": **"Signup with your phone number into the app. Signing in as an owner was never this easy. It is owners-only access."** (apps.apple.com/in/app/swiggy-owner/id1209732136, fetched 2026-10-19) |
| OTP login flow is the shipped mechanism | APKMirror Changelog, Swiggy Partner App 5.44.0: **"New OTP login flow - Whatsapp Consent for communication"** (apkmirror.com/apk/swiggy/swiggy-partner-app/swiggy-partner-app-5-44-0-release) |
| Registered number → OTP → dashboard | partner.swiggy.com walkthrough: **"Put your registered mobile number or e-mail → Fill in OTP sent or your password → Get to your dashboard"** (iemlabs.com, Swiggy Partner: Restaurant Registration & Login Process 2025, fetched 2026-10-19) |
| India-wide phone-first pattern is standard | In-repo: [`docs/research/checkout-conversion-optimization-2025-2026.md`](../research/checkout-conversion-optimization-2025-2026.md) — "Swiggy/Zepto/Blinkit all use phone-first auth" (line 20), "Phone + OTP (Swiggy SSO)" competitor table (line 338) |

Flow shape: enter **registered** restaurant owner phone → SMS OTP → token → dashboard. Role decided by **what the number is registered to**, never client-entered. No Google OAuth for partners (Zomato does the same; numbers are the identity).

## Faltu mapping (no API change — `/auth/otp/*` already staff-capable)

| Swiggy behavior | Faltu implementation |
| --- | --- |
| Registered phone number input | `POST /auth/otp/send { phone }` — `normalizePhone` (`+?\d{10,15}`), rate-limited 5/h |
| SMS OTP, single use, short-lived | 6-digit code, sha256-hashed at rest (`faltu:auth:otp:*`, 5-min TTL), timing-safe compare, 5 verify attempts/15 min |
| Role comes from registration, not the client | `POST /auth/otp/verify` accepts `role` but **only echoes it**: `requestedRole !== user.role` → 403 `ROLE_MISMATCH` (role text sanitized before echo) |
| Store binding comes from registration | `partner` → `prisma.store.findFirst({ partnerId: user.id })` → `storeId` claim; token signed server-side (`signToken`) |
| Session continuity | response also returns `refreshToken` (7-day `faltu:auth:refresh:*`); `/auth/refresh` re-mints and re-resolves partner store |
| Dev fallback (no SMS webhook) | `SMS_WEBHOOK_URL` unset = console log; **"Sign in with token (dev)"** card retained below the OTP card |

Mobile surface: `apps/restaurant-mobile/App.tsx` — "Sign in with phone" card (phone input → Send OTP → 6-digit input → Verify), partner role requested, JWT paste demoted to dev. Phone normalization helper: `apps/restaurant-mobile/src/labels.ts` `toPhoneE164` (+91 for 10-digit, tests in `labels.test.ts`).

Seed partner for demos: phone `+918888888888` → partner `88888888-8888-4888-8888-888888888888` → Faltu Demo Store `22222222-2222-4222-8222-222222222222`.

## Rider-side evidence (same pattern) & Faltu rider app

| Aspect | Evidence |
| --- | --- |
| Swiggy rider app is the same phone-first auth surface | Google Play listing `in.swiggy.deliveryapp` ("Swiggy Delivery Partner App"), fetched 2026-10-19: "earn up to ₹60,000 per month… **24×7 Emergency & Live Order Support, Easy Weekly Payouts** with an Opportunity to Cash Out Daily" |

Faltu rider app: `apps/delivery-mobile` AuthGate now opens with the same "Sign in with phone" card (`requestRiderOtp`/`verifyRiderOtp` in `src/api.ts`, `role=rider`; `src/phone.ts` `toPhoneE164` + `phone.test.ts`). Seed rider: `+916666666666`. Verified on device (2026-10-19): send → `POST /auth/otp/send` 200 → webhook capture → `verify` 200 → Home loads the seeded assignment (Order 05c520f7, ₹90).

Swiggy rider "24×7 Emergency & Live Order Support" parity: rider Home carries the emergency call action (`sosUrl()` → `tel:` EMERGENCY_NUMBER) plus a full Support surface (`POST /support`, riders allowed). Curl evidence 2026-10-19: rider `POST /support {subject:"Rider emergency"}` → **201 `{status:"OPEN", intent:"delivery"}`** (moderation classifier tags it `delivery`).

## Offer-path evidence (2026-10-19) — device + backend

| Step | Evidence |
| --- | --- |
| Rider online, offers poll active | Device Home: "Waiting for offers", Online chip, offers poll every 15s (`useRiderData.ts` L914–925) |
| Offer created (ops force) | `POST /dispatch/offers {orderId, riderId}` as admin → 201 `{count:1, offers:[{status:"OFFERED", score:0.5, expiresAt:…+30s}]}` |
| Offer TTL | `OFFER_TTL_MS = 30_000` (`service.ts:1059`) — countdown badge on device |
| Offer on device | Offers tab: "27s left" countdown, NEW badge, surge 3.0×, Accept/Decline buttons (screenshot `rider-offer5.png`, `rider-offer7.png`) |
| Accept (API) | `POST /dispatch/offers/:orderId/accept` as rider → 200 `{status:"ACCEPTED"}`; DB: Order→ASSIGNED, DispatchAssignment→ASSIGNED |
| App shows active delivery | Home tab: ACTIVE DELIVERY card (Order fc1696ee, Picked up, ₹90) — queued assignments roll over as current completes |

### Backend bug found & fixed (`7f03e7d`)

**Symptom:** `POST /dispatch/offers` (ops re-offer) → 500 `PrismaClientKnownRequestError` at `createManyAndReturn` (service.ts:1448).

**Root cause:** `DispatchOffer` has `@@unique([orderId, riderId])` (schema.prisma:482). Once an offer for a pair expires, the spent row blocks any new insert — the documented "ops re-offer via createOffers" path (service.ts:1552 comment) 500'd forever after the first offer expired.

**Fix:** On `P2002`, fall back to per-row `upsert` keyed by `orderId_riderId` — revives the spent row (status→OFFERED, new score/factors/expiresAt). Happy path (`createManyAndReturn`) unchanged. Regression test added in `offers.test.ts`.

### Peak-mode discovery

`PATCH /dispatch/batch/peak {peak:false}` (admin) — the fleet was in batch/peak mode (surge multiplier ≥ threshold), causing every PACKED order to be Hungarian-auto-assigned instantly. Offers only surface when peak mode is off (or no good match). For the offer-path demo, peak was toggled off.

### Physical Accept tap — device-verified (2026-10-19)

| Step | Evidence |
| --- | --- |
| Rider goes online (device tap) | Tapped "Go online" on the Offers tab → button showed "Working…" → empty state switched to "No offers right now / New delivery requests appear here" (the online state). Needed a location fix first: indoor device has no GPS, so a mock fix was injected (`cmd location providers add-test-provider gps|fused` + `set-test-provider-location 28.6139,77.2090`) — the app's own "Go online" path requires a fix. |
| Offer reaches the device | Order 834d4d8b packed by the kitchen (PICKING→PACKING→PACKED) with batch/peak off → `GET /dispatch/my-offers` 200 → card on screen: "9s left" countdown, NEW badge, SURGE 3.0×, Accept/Decline, Offers badge = 1 |
| **Physical Accept tap** | `adb shell input tap` on the Accept button → device-issued `POST /dispatch/offers/834d4d8b-e7bf-460c-b826-50b34056a724/accept` → **200**; Order → `ASSIGNED`; `DispatchAssignment` → rider `bbbb…`, `ASSIGNED` |
| Rider transition from the same app | Device tap drove `PATCH /orders/fc1696ee-a29d-44f6-ba66-9284241a0c75/status` → **200**, Order → `IN_TRANSIT`, app chip "On the way", NEXT ACTION "I'm here" |

### App-side bug found on the way: 304 wiped the offers list (`bed67b9`)

**Symptom:** an offer appeared on the device for one poll cycle and then vanished — the Offers tab went back to "No offers right now" while the server still held an `OFFERED` row. Server log showed only `304` responses for `GET /dispatch/my-offers` during the offer's entire 30s life.

**Root cause:** React Native's fetch revalidates with `If-None-Match`; a 304 arrives with an **empty body**. `packages/api-client` treated every non-2xx as an error (`throw new ApiError`) and the app's list reads turn a failed read into "no data" (`listMyDispatchOffers().catch(() => [])`) — so every poll after the first 200 **wiped the list**. The 30s offer TTL was therefore unreachable: the card could never be tapped.

**Fix:** the api-client keeps the last 200 body per GET path (method+path+token, GET only, bounded at 200 entries) and serves it on a 304; real errors still throw. Regression test in `packages/api-client/src/api-client.test.ts`.

**Device build used for this verification:** release APK (`./gradlew assembleRelease`, debug keystore) with the embedded bundle — the RN dev client requests `/index.bundle` while this monorepo's Metro serves `/apps/delivery-mobile/index.bundle`, so the dev-server path 404s ("Unable to load script").
