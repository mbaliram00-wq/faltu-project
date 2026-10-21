# REA Target Register

**Status:** Implemented
All targets are on-device or local artifacts obtained from the user's own device. No third-party/mirror artifacts. No live-service interception.

| # | Target | Type | Exact identity | Access | Method | Artifact |
|---|---|---|---|---|---|---|
| 1 | moto_g85_5G | Physical device | serial `ZA22347M3M`, USB, `state=device`, product `malmo_g` | Full (user-owned) | `list_adb_devices` | ev `638fb7ae…` |
| 2 | Swiggy consumer app | APK set (base + splits) | `in.swiggy.android` v4.120.0 (1865), base sha256 `65948848…7232` | Full | `resolve_adb_packages` + `pull_adb_package` | ev `b93cc29e…`, local `/tmp/opencode/apks/in.swiggy.android/base.apk` |
| 3 | Swiggy Partner | APK set | `in.swiggy.partnerapp` v19.8.0 (397), sha256 `f093392f…04ca` | Full | same | ev `1a2c7752…`, `/tmp/opencode/apks/in.swiggy.partnerapp/base.apk` |
| 4 | Swiggy Delivery | APK set | `in.swiggy.deliveryapp` v11.85.3 (118503), sha256 `64900080…248` | Full | same | ev `e2ce8c5f…`, `/tmp/opencode/apks/in.swiggy.deliveryapp/base.apk` |
| 5 | IM Retails Tasks | APK set | `com.swiggy.swiggyvendorapp` v16.1 (346), sha256 `2ea81b7e…ded2` | Full | same | ev `d6e13b2f…`, `/tmp/opencode/apks/com.swiggy.swiggyvendorapp/base.apk` |
| 6 | Faltu Delivery (own app!) | APK on same device | `app.faltu.delivery` | Detected, out of audit scope | package match during search | — |
| 7 | Instamart standalone | — | `in.swiggy.android.instamart` (Play) | Not installed — not pulled; **uninspected** | Play listing only | — |
| 8 | swiggy.com / instamart.in / partner / ride web | Web | browser + static fetch | Static fetch only | websearch/webfetch | — |
| 9 | Browser session | — | chrome-devtools MCP | Available, not used for logged-out SPA deep-dive (kept out of scope/time) | — | — |

## Toolchain notes (actuality as of run)

- REA MCP live with 200+ tools; `inspect_android_package` blocked by missing `REA_JADX_MCP_JAR` (Dex engine) — **capability gap in environment**.
- Fallback executed instead: `aapt2`/`aapt` from Android SDK 36.0.0 for badging, xmltree, resources; plus direct byte mining of RN bundles (`unzip` + `strings`). No dynamic/instrumented analysis performed.
Evidence IDs are abbreviated (`ev_` + first 16 hex of the 64-char ID) at capture time. The REA in-session store does not survive tool restarts (verified: bundle empties), so the **SHA-256 digests recorded here are the stable anchors** for reproducing every observation.
- No interceptors, no emulators, no virtualization; all runs local CLI (adb 37.0.1 from `/home/bali/Android/Sdk/platform-tools/adb`).

## What each target actually yielded

- **Manifests/badging:** all package ids/names/versions, both target/compile SDK, 28–117 activities each, exact custom schemes/deep-link hosts, all `uses-permission` sets.
- **String pools (aapt dump strings):** resource-level feature tokens (order ringtones, self-serve ads assets, handover/MLC popups, One BLCK badges, scenes gradients, Instamart brand icons, picker QC imagery incl. expiry/quantity/special SKU).
- **RN bundle keyword census (strings pass):** Partner: outlet/menu/payout/prep/rating/review/campaign/insight/chat/invoice/batch/voice/photo; IM Retails Tasks: pick/pack/cycle/variant/tax/dispatch/damage/inwarding/expiry/short/inventory/camera/handover/audit/shift/badge/price/leave/staging/replenish/catalog/rejection/shrink.
- **Web:** cross-checks for Instamart standalone launch, One/One BLCK launches, Dineout scale, Scenes launch, IRCTC aggregator role, Lynk deal, closures (Genie/Minis/Pyng/SNACC), Maxxsaver launch.

## Explicitly excluded

- Logging in on any surface, intercepting request/response, emulating deliveries, scraping production systems, reverse-engineering any non-Swiggy app on the device.
- Staged/`swig.gy` hosts looked only into their definition as App Link alternate hosts from the vendor app's manifest; no staging environment touched.
