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
