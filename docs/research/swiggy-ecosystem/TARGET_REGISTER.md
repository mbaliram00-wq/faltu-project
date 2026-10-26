# Swiggy Target Register (Phase 0–2)

## Android (device ZA22347M3M, installed 2026-10-23)

| Target | Package | Version (code) | Artifact source | Access | REA capability coverage | Status |
|---|---|---|---|---|---|---|
| Swiggy consumer (main) | `in.swiggy.android` | 4.120.1 (1866) | Pulled from device via `pull_adb_package` (base + 2 splits) | Unauthenticated runtime only | inspect_adb_package ✅; pull ✅; manifest strings via unzip/strings ✅; jadx ❌ (not configured) | ✅ verified |
| Swiggy Partner | `in.swiggy.partnerapp` | 19.8.0 (397) | Pulled (base + 2 splits) | Unauthenticated only | same | ✅ verified |
| Swiggy Delivery Partner | `in.swiggy.deliveryapp` | 11.85.3 (118503) | Pulled (base + 2 splits) | Unauthenticated only | same | ✅ verified |
| Swiggy Vendor (picker/dark-store) | `com.swiggy.swiggyvendorapp` | 16.1 (346) | Pulled (base + 3 splits) | Unauthenticated only | same | ✅ verified (new discovery) |

## Android (Play Store only — not installed on device)

| Target | Package | Play rating | Downloads | Notes |
|---|---|---|---|---|
| Instamart standalone | `in.swiggy.android.instamart` | 4.6 | 50M+ | Separate seller entity on iOS |
| toing | `in.swiggy.android.toing` | 4.5 | 10M+ | Value-focused food app |
| Choice Delivery Partner | `in.swiggy.deliveryapp.choice` | 3.8 | 500K+ | Separate rider product |
| Dineout (Android) | `com.dineout.book` | 4.7 | — | Dining offers/reservations |
| CREW (travel concierge) | `in.co.crew` | 4.1 | — | Outside food core |
| Swiggy Partner (Play listing) | `in.swiggy.partnerapp` | 3.2 | — | same as above |

## iOS (iTunes search API)

| Target | Bundle | Version | Ratings | Notes |
|---|---|---|---|---|
| Swiggy consumer | `bundl.swiggy` | 8.8.0 | 2.0M @ 4.44 | — |
| Instamart | `bundl.instamart` | 8.7.5 | 259K @ 4.57 | Seller: Swiggy Instamart Pvt Ltd |
| toing | `bundl.toing` | 7.4.0 | 79K @ 4.43 | — |
| Swiggy Owner (partner iOS) | `bundl.swiggy.owner` | 9.6.0 | 1.0K @ 1.86 | iOS partner app; Android counterpart = Partner App |
| Dineout / CREW / rider apps | — | — | — | Not found on iOS (Android-first) |

## Web properties

| Target | URL | Access |
|---|---|---|
| Swiggy consumer web | `www.swiggy.com` | ⛔ AWS WAF challenge (HTTP 202) from this host |
| Swiggy root redirect | `swiggy.com` | 301 → www, then WAF challenge |
| Instamart web | `instamart.swiggy.com` | 200 but location-gated (404 without city route) |
| Dineout web | `dineout.co.in` / `www.dineout.co.in` | ⛔ connection failed (exit 60) |

## Engineering publications
- `bytes.swiggy.com` — unreachable (timeout) this session. Retry later.

## REA capability coverage summary
- Android package metadata + pull: ✅ (adb)
- Manifest/strings extraction: ✅ (unzip + `strings -el`)
- Java decompilation: ❌ (jadx not configured; Ghidra can't read DEX)
- Android resource decoding: ❌ (apktool not configured)
- Runtime observation: ⚠️ available (adb screen/logcat) but limited to unauthenticated flows; not yet run
- Web observation: ⛔ WAF-blocked / location-gated
- Frida instrumentation: ❓ not yet checked (`list_frida_devices`)
- Evidence bundles: ✅ (`export_evidence_bundle` available)