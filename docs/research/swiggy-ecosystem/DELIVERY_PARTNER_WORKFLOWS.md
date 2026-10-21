# Delivery Partner Workflows (Swiggy)

**Status:** Implemented
Basis: `in.swiggy.deliveryapp` v11.85.3 APK manifest/content (RN + dev artifacts), ride.swiggy.com App Links, HyperSnap/HyperKyc/Cashfree/KnowNuggets SDK activities. Tags *(O)/(D)/(I)/(U)*.

## One app, two supply contexts

- Package covers **food** and **Instamart grocery** deliveries — no separate grocery-rider app found (Play or device) *(O absence within bounds; see Unknown)*.
- Food pickup: restaurant partner handover (Partner app has the handover timer UI counterpart) *(I pairing)*.
- Grocery pickup: dark-store handover (IM Retails Tasks has `dispatch`/`handover`/`staging` tokens) *(I pairing)*.

## Registration cycle (onboarding)

- Phone auth via **Firebase** (`GenericIdpActivity`, `RecaptchaActivity`) *(O)*.
- Vehicle/driver KYC via **HyperSnap + HyperKyc** (face, docs, QR) *(O)*.
- Exact document checklist/eligibility *(U)*.

## Availability, shifts, attendance

- KnowNuggets SDK: attendance camera + geo-map check-in, shift editing, leave/training/community surfaces also present in this app *(O)*.
- Suggests: login-hub pattern = attendance + shift + documented trainings before order acceptance.

## Ride assignment flow

- Schemes: `swiggydelivery://`, `swiggyfooddelivery://`, `app://ride.swiggy.com`, plus `ride.swiggy.com` App Links (push→web→app bridge) *(O)*.
- Constants: background location (`ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION`) — tracking is continuous during shift *(O)*.
- Batch/multi-order/manual routing: *(U)* (not observable in static manifest; historical docs mention batching generally, no specifics).
- Cashfree PG SDK activities (`CFCoreUPIPaymentActivity`, `CFCoreModalActivity`, `CashfreeNativeCheckoutActivity`) — likely **rider-side payment**: step-noded COD/e-money reconciliation; ambiguity *(U)*. Could also serve rider fee refunds or wallet top-up. Not customer checkout (this is a rider app).

## Pickup → delivery → POD

- Camera + crop activities (`CropImageActivity`) ⇒ proof-of-delivery photos need exact framing/cropping standard *(O)*.
- HyperSnap QR scanner → also used at pickup (parcel QR) *(I)*.
- Consumer call bridge: `CALL_PHONE` + `READ_PHONE_STATE` *(O)*.
- On-time-window UX, idle earning screens, surge/incentive screens: *(U)* from statics.

## Failure paths & recovery

- Offline/Poor network: nothing explicit in manifest; likely resilient background location buffering *(I only, marked low confidence)*.
- Cancel/return/None/Destination-Close: audio+notification equivalents not found in the strings I sampled — marked low-confidence *(O absence only within tokens sampled)*.
- Safety Hotline: KnowNuggets `KnowHotlineFormView` — incident/hotline form in-app *(O)*.

## Earnings

- Payout identity + history UI exists; via Cashfree rails per SDK presence *(I)*. Fee model schedules *(U)*.

## Deep-link hosts

| Host | Meaning |
|---|---|
| ride.swiggy.com | deep-link dispatcher |
| www.superdeapp.com | legacy/unverified host (acquired surface?) |

## Anti-temptation: what NOT to copy

- Do not copy Cashfree SDK presence as "Swiggy riders pay with Cashfree" — this is a rider-facing SDK; purpose is unverified. Faltu rider app (`apps/delivery` Expo shell) should keep its payments on the main PSP domain, only mirroring earnings payout.
