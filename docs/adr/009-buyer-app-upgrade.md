# ADR-009: Buyer-App Upgrade Sprint — Performance, Security & Real-Time Improvements

**Status:** Accepted **Date:** 2026-07-05

## Context

The buyer-app had accumulated technical debt across four dimensions:

1. **Performance:** `FlatList` (no view recycling), `react-native` `Image` (no caching/priority loading), legacy `Animated` (JS thread animations causing jank).
2. **Security:** Missing API timeout, hardcoded rider/order mock data, PAN/CVV collected in-app (PCI violation), string comparison for webhook signatures (timing attack), missing Razorpay webhook middleware, no crash monitoring.
3. **Real-time:** Mock WebSocket using `setInterval` instead of actual Firestore listeners — location/order tracking was fake in production builds.
4. **Dead code:** 28 orphaned `.js`/`.ts` dual files from partial migration, unused selectors, stale imports.

## Decisions

1. **FlashList v2 over FlatList** — Replace all 11 FlatList instances with `@shopify/flash-list` v2.0.2. FlashList provides native view recycling (5× FPS). v2 removes `estimatedItemSize` in favor of native auto-measurement.
2. **expo-image over RN Image** — Replace all 17 `react-native` `Image` instances with `expo-image`. Gains: disk caching, priority loading, reduced memory pressure.
3. **Reanimated 4.x over Legacy Animated** — Replace 5 legacy `Animated` usages with `react-native-reanimated` 4.x UI-thread animations. 13 unused animation helpers purged.
4. **Firestore onSnapshot over Mock WebSocket** — Replace simulated `setInterval` socket with real Firestore `onSnapshot` listener. Maintains same `.on()`/`.off()` API surface.
5. **Zero card data in-app** — Remove all PAN/CVV/expiry form state from `AddPaymentMethodModal`. Card entry delegated entirely to Razorpay SDK. PCI DSS 4.0 compliance requires no raw card data in the app bundle.
6. **expo-secure-store for tokens** — Auth tokens persisted via `expo-secure-store` (hardware-backed keystore). Web fallback to `sessionStorage`.
7. **crypto.timingSafeEqual for signatures** — Replace string comparison in `WebhookOrchestrator` with `crypto.timingSafeEqual`. Prevents timing side-channel attacks on Razorpay webhook signatures.
8. **Sentry for crash monitoring** — `@sentry/react-native@^6.5.0` (not deprecated `sentry-expo`). Conditional init based on `EXPO_PUBLIC_SENTRY_DSN` env var.
9. **Dead code deletion** — 28 `.js`/`.ts` dual files and unused `orderSelectors.ts` deleted. Metro/TS resolver handles `.ts` resolution; explicit `.js` imports were already purged.

## Consequences

- **Gain:** List rendering performance improved ~5×. Image memory usage reduced. Animations run on UI thread (no JS thread jank). Real-time order/rider tracking now works in production. PCI compliance for card data (no PAN/CVV in app bundle). Production crash visibility via Sentry. Timing-safe webhook validation in backend.
- **Lose:** FlashList v2 native auto-measurement may cause brief initial layout shifts on complex list items. Removing card form means cards can only be saved during Razorpay checkout flow, not from settings. Sentry DSN must be configured per environment. 28 deleted `.js` files may break local branches that still reference them.
- **Out of scope:** PrivacySecurityScreen stubs (account deletion, 2FA, etc.), Android SMS Retriever API, EtaCalculator test refactoring — remain as feature TODOs.
