# Swiggy Evidence Ledger

Observations vs inferences separated. Evidence IDs are real where REA assigned them; otherwise tagged `LOCAL-*` / `WEB-*`.

## A. Artifact identity (REA, device)
| ID | Observation | Evidence | Confidence |
|---|---|---|---|
| E-001 | Main app `in.swiggy.android` v4.120.1 (code 1866), 46 requested permissions | inspect_adb_package `ev_0ca3ba3d8a8cb2e6e5b82e09053132df8810fc69e8c7beb8ba3070010d54fe58` | observed |
| E-002 | Partner app `in.swiggy.partnerapp` v19.8.0 (397), 37 perms | `ev_eeec966683da587085a68e22189e4e04eb75c345fa95c6bd346fb9080534efdb` | observed |
| E-003 | Delivery app `in.swiggy.deliveryapp` v11.85.3 (118503), 33 perms | `ev_358ab9269d8ad9b8dac34533c33e2d3c6e03bf6964af499653024de68c1a3d85` | observed |
| E-004 | Vendor/picker app `com.swiggy.swiggyvendorapp` v16.1 (346), 38 perms | `ev_392ff8bdd3684b7e621121051aa95fd28894c0fc7944e3aca2012b5f0789fc99` | observed |
| E-005 | APK pull complete for all 4 (base + splits) with SHA-256 | `ev_7c76aa3c…`, `ev_f3cf92aa…`, `ev_d817eafe…`, `ev_75255c28…` | observed |

## B. Manifest component inventory (LOCAL extraction, no REA Evidence ID)
- `LOCAL-MANIFEST-MAIN`: 115 unique `in.swiggy.android.*` components extracted from `AndroidManifest.xml` via `strings -el` (saved `/tmp/opencode/main-components.txt`).
- `LOCAL-MANIFEST-PARTNER`: 32 components (React Native; HyperKYC, complaints polling, overlay bubble, timer service).
- `LOCAL-MANIFEST-DELIVERY`: 25 components (foreground service, FCM, camera, KnowSDK nuggets, smart PN, quick launch, SMS receiver).
- `LOCAL-MANIFEST-VENDOR`: 8 components (React Native; firebase init) — picker app.

## C. Endpoint / host inventory (LOCAL string extraction from classes.dex)
- `LOCAL-ENDPOINTS-MAIN`: host list including app.swiggy.com, dash.swiggy.com, disc.swiggy.com (launch), fna, fulfillment-middleware, insanlygood, instamax, maps, pos, profile, spns, stores, tns, chkout, payments, webviews, analytics, media-assets, instamart-media-assets, toing-media-assets, dineout-media-assets, dinersone-proxy, promos, www.swiggy.com, swiggy.com, dineout.co.in.
- `LOCAL-ENDPOINTS-PARTNER`: partner.swiggy.com, rms.swiggy.com, vhc-app/composer.swiggy.com, vas-portal.swiggy.com, partner-helpcenter.swiggy.com.
- `LOCAL-ENDPOINTS-DELIVERY`: ride.swiggy.com, super-app.swiggy.com, stores.swiggy.com/generate-token, driver-media-assets.
- `LOCAL-ENDPOINTS-VENDOR`: picker.swiggy.com, picker-api-gateway.swiggy.com, dp-uat.swiggyops.de.

## D. Store listing metadata (WEB-PLAY-*, WEB-IOS-*)
- `WEB-PLAY-MAIN`: Play listing fetched 2026-10-23 — name "Swiggy: Food Instamart Dineout", 100M+ downloads, #4 top free food & drink, Editors' Choice, updated 2026-10-15; feature copy (food/Instamart/Dineout/One/IRCTC train); payment methods list; Swiggy One benefits.
- `WEB-PLAY-SIBLINGS`: toing (10M+), Delivery Partner (10M+), Choice Delivery (500K+), Partner (3.2), Dineout (4.7), CREW (4.1), Instamart standalone (50M+).
- `WEB-IOS-MAIN`: iTunes search — bundl.swiggy v8.8.0, 2.0M ratings 4.44.
- `WEB-IOS-SIBLINGS`: bundl.toing 7.4.0; bundl.instamart 8.7.5 (seller Swiggy Instamart Pvt Ltd); bundl.swiggy.owner 9.6.0 (partner iOS). Dineout/CREW/rider not found on iOS.

## E. Blocked / unreachable
- `BLOCK-WAF`: `www.swiggy.com` returns HTTP 202 with `x-amzn-waf-action: challenge` (CloudFront WAF) from this host. Consumer web journeys not observable.
- `BLOCK-LOCATION`: `instamart.swiggy.com` returns 200 but renders "404 Uh-oh … doesn't exist" without a resolvable city route; no API calls beyond assets.
- `BLOCK-DINEOUT-WEB`: `dineout.co.in` / `www.dineout.co.in` connection failed (curl exit 60).
- `BLOCK-ENGINEERING`: `bytes.swiggy.com` timed out.
- `BLOCK-JADX`: jadx not configured → no Java decompilation of DEX.
- `BLOCK-APKTOOL`: apktool not configured → no resource decoding.

## F. Inferences (not directly observed)
- Partner app is React Native (MainApplication/MainActivity; `index.android.bundle`).
- Vendor app is the Instamart picker/dark-store app (endpoints `picker.swiggy.com`, `picker-api-gateway.swiggy.com`).
- `com.swiggy.swiggyvendorapp` is not a generic vendor app but picker/dark-store operations.
- Swiggy consumer app aggregates Food + Instamart + Dineout + One + IRCTC train inside one APK (component names for all present).
- Swiggy One membership is a feature, not a separate app (no standalone One app found).
- IRCTC train food is a feature inside main app (IrctcActivity + profile.irctc.journey endpoint).
- Component list implies a Lynx (webview) based cart (`foodcart.ViewCartLynxActivity`) and Compose host screens.

## G. Unknowns
- Backend service boundaries, DB schemas, dispatch algorithm, ETA model, ranking algorithms — not observable from client artifacts.
- Order state machine exact transitions — inferred from Faltu's own mirrors; not verified from Swiggy code.
- Auth flows internals (OTP endpoints partially visible: profile.swiggy.com api/v2/v3 sms_otp/whatsapp_otp/request_call_verification).
- Payment gateway integration details beyond Juspay (chkout.swiggy.com, payments.swiggy.com, webviews swiggy-money).
- Whether Choice Delivery / Instamart standalone / Toing / CREW expose additional surfaces — not installed; only store metadata available.
- Frida runtime capability not yet exercised.