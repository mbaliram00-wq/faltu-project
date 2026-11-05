# Faltu Delivery Mobile (Expo)

**Status: Partial, server-backed rider workflow.** The mobile shell consumes `@faltu/api-client`; operational rules live in `@faltu/delivery-app` and the order/dispatch backend.

## Run

```bash
# API + seed
make dev

# Mobile
pnpm --filter @faltu/delivery-mobile start
# then press i / a / w for simulator / device / web
```

Sign-in: **Sign in with phone** (10-digit Indian number → SMS OTP, `role=rider`).
The seeded rider number is `6666666666` → `+916666666666`. Unknown phone numbers
create buyer accounts only, so use the seed rider for local development. Dev
fallbacks remain: **Dev sign in** (`AUTH_DEV_LOGIN=1`) or a minted rider JWT.

On a physical device over USB the release APK talks to `localhost:3000` via
`adb reverse tcp:3000 tcp:3000` (+3001 for the WS gateway); over Wi-Fi set
`EXPO_PUBLIC_API_URL=http://<your-lan-ip>:3000`. Release APKs need
`android:usesCleartextTraffic="true"` in `android/app/src/main/AndroidManifest.xml`
for HTTP development hosts (already set).

## Implemented surfaces

- **Home / availability:** server-backed online/offline state, GPS readiness, active delivery, weekly settlement snapshot and pending payout.
- **Offers:** live countdown, ETA/surge factors, accept/decline, pending action state and screen-reader announcement for newly received offers.
- **Active delivery:** server-backed phase timeline, pickup/drop-off map deep links (opens the installed maps app; not in-app turn-by-turn navigation), arrival actions, failure-reason flow and report-problem path.
- **Pickup handover:** an optional short-lived code field is shown for an assigned order. Store staff issue the code from their partner/dispatch surface; the backend checks it only when `pickup_handover_verification` is enabled. The flag remains OFF until all food and grocery store/rider device paths are verified.
- **Delivery proof:** OTP request/submit is the default server-enforced path. Camera capture and server-owned photo upload are wired in the client. Evidence is private (not served by the public catalog-image endpoint) and can be read only through an authenticated, order-scoped route. Rider camera/upload controls query `photo_delivery_proof` after sign-in and stay hidden when the server flag is off or unavailable. PHOTO proof still requires the backend flag. COD and orders at/above the server's high-value threshold require OTP regardless of that flag.
- **COD:** partial/full cash collection uses the required idempotency key and durable server ledger; ambiguous responses reconcile against the server before retry.
- **Earnings:** server-backed rider accrual, dispatch history and settlement/payout states. Displayed accrual is not a bank payout until settlement and payout complete.
- **Location:** `expo-location` foreground GPS, background tracking for an active delivery when Android's background permission is granted, plus server location updates. Runtime battery, thermal and low-end-device performance still require field measurement.
- **Notifications:** order deep-link routing; WebSocket/polling fallback remains available if push credentials are not configured.
- **Profile / support:** profile editing, EN/HI language selection, preferences and support cases. Bhojpuri rider localization is not complete.

## Not implemented / not verified

- No in-app turn-by-turn navigation or masked customer voice relay. Navigation opens an external maps app; customer-contact UI honestly reports that the relay is unavailable.
- Photo evidence capture/upload has not yet been verified on a physical Android device (camera permission denial, process death, upload timeout, retry and evidence ownership cases remain device-release checks).
- Real-world GPS accuracy, low-end Android battery/frame-time, network reconnect behavior under field load and TalkBack language/contrast checks are not yet measured.
- Full rider KYC, scheduled shift/attendance and approved onboarding policy are separate workstreams, not implied by the online/offline availability toggle.

## Release gates

Keep `pickup_handover_verification` and `photo_delivery_proof` OFF until server integration tests, partner/picker surface, rider flow, Android device checks and ops rollback procedure all pass. OTP remains the safe delivery-proof path; never bypass the server's COD/high-value OTP requirement.
