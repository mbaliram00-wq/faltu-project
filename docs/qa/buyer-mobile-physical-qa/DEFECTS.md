# Defects

## DEF-001 (P2) — Backend unavailable for QA
- Component: environment
- Commit: 1c9a7e9674437972ef51d6897194b16196038b3f
- Device: moto g85 5G (ZA22347M3M), Android 16
- Repro: No PostgreSQL/Redis/monolith running; home/cart/order flows cannot load data.
- Expected: local dev backend available
- Actual: connection refused on :3000
- Evidence: curl :3000/health → 000; no postgres/redis processes
- Remedy: provision DB/Redis per make setup; re-run QA

## DEF-002 (P3) — Cleartext traffic enabled in manifest
- Component: android/AndroidManifest.xml
- `android:usesCleartextTraffic="true"`
- Risk: production builds could send traffic over HTTP
- Remedy: disable for release or gate by build type

## DEF-003 (P3) — Legacy storage permissions
- `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE` unnecessary on Android 16
- Remedy: remove or scope to legacy

## DEF-004 (P3) — apiBaseUrl fallback to localhost
- src/config/apiBaseUrl.ts falls back to http://localhost:3000 if EXPO_PUBLIC_API_URL unset
- Risk: production bundle without env var points to localhost
- Remedy: fail build or require env var for production

## DEF-005 (P3) — 2 vitest tests fail under Node 26
- src/screens/order-tracking-polling.test.ts, product-detail-request.test.ts
- Cause: `new URL('./...', import.meta.url)` scheme error in this Node version
- Remedy: use fileURLToPath or fs path resolution