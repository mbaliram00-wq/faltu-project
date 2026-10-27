# Architecture Hypotheses (Swiggy)

**Status:** Implemented
Labels: **O**bserved (in the four APKs) / **D**ocumented (authoritative public source) / **I**nferred (needed to explain observations) / **U**nknown. Ground rule: no Swiggy microservice, DB, broker, or internal API contract is asserted beyond what evidence supports.

## Verified integration layer (O — string/perm/activity evidence)

| Concern | Client-visible evidence |
|---|---|
| Payment orchestration | `upi://pay|mandate`, `juspay://pay`, `credpay://checkout`, `nb://pay` return schemes in consumer app → orchestrator pattern (Juspay-like) + direct rails |
| KYC | HyperVerge HyperSnap + HyperKyc in consumer/partner/rider APKs |
| Food photography | Spyne AI `foodsdk` (guided menu shoots, drafts, reshoot) |
| Marketing automation | MoEngage in **all four** APKs (push, in-app, storage provider) |
| Attribution | Branch (`*.app.link`, `*.onelink.me`) in partner app |
| Auth (rider/store) | Firebase phone auth + reCAPTCHA (GenericIdp + Recaptcha activities) |
| OTA app delivery | HotUpdater in partner APK — RN JS updates without store exit |
| Shift/community infra | `com.loctoc.knownuggetssdk` (attendance, shifts, chat, courses, forms) in rider + IM roller apps |
| Payments inside rider app | Cashfree PG SDK activities (purpose I: earn/payout, not consumer checkout) |
| ML/Computer vision | ML Kit bits + HyperSnap face/doc liveness; anti-spoof `(DETECT_SCREEN_CAPTURE` on partner = privacy compliance) |
| Rendering stacks | Consumer: native + Jetpack Compose host + Lynx cart; Partner/IM/delivery: React Native |
| Maps | `com.samsung.android.mapsagent.READ_APP_INFO`, Huawei appmarket perms → device-map vendor sniffing |
| Web portals | `partner.swiggy.com`, `vendor-portal.production.singapore.swiggy.cloud` (+ `.swig.gy` staging) as App Link hosts |
| Train food | dedicated `swiggyirctc://irctchome` deep-scheme + PNR flow (D: IRCTC eCatering site) |

## Shape of the ecosystem (I, evidence-backed)

1. **One-core, many clients**: consumer app = single identity+address+cart+profile core with vertical modules (DOM combined inventory implies cross-vertical logic).
2. **Separate onboarding/auth domains** for partner/rider/vendor — different identity stacks (partner: HyperKyc; rider/vendor: Firebase) though likely converging into the same account system; exact account relation *(U)*.
3. **Store ops are fully instrumented**: barcode+attendance+photo-QC tokens ⇒ event-sourced, auditable fulfillment — a client of an inventory/ordering core with hard stock accounting.
4. **Payment surface is orchestration-level**: multiple rails with mandated deep-link return flows; real instrument choices hidden behind orchestrator.
5. **Partner side is alarm-driven**: exact alarms + overlay + ringtones = a real-time-ish freshness contract between gateway and restaurant.
6. **Store + rider + partner access customer PII minimally?** From CAPTURE-proof/RECORD-audio perms + DETECT_SCREEN_CAPTURE: secrets are protected at edge; actual PII handling rules *(U)*.

## Back-end shape guesses (I only — treating ends strictly from evidence)

- A transaction backend exposing order state and status callbacks to 4 independent stacks is required to explain speaker/alert + push interplays.
- No public claim on DB/datastore, event bus, or microservice topology is made. Meaningful sim: the *monolith-with-modules* pattern Faltu already implements is inside the plausible design space — but **Swiggy's exact topology is Unknown**.
- staging domains exist (`swig.gy`) → multi-env deploys at minimum.

## Explicit unknowns — keep as gaps, not features

- Search/rank/merchandising internals; menu sync pipeline precision; batch dispatch algorithms; settlement loops; fraud; SOC compliance posture; internal SLOs.
