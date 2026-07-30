# Supplier Onboarding App

**Last Updated:** 2026-07-24
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Expo/Vite UI not bundled yet.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Mobile (Expo/React Native) — B2B supplier registration and onboarding.

The Supplier Onboarding app handles the complete registration flow for new B2B suppliers — document verification, bank account validation, catalog onboarding, and training. Part of Phase 2 alongside core B2B supply chain.

**Cross-cutting references:** [SECURITY.md](../SECURITY.md) · [CRASH_REPORTING.md](../CRASH_REPORTING.md) · [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [AB_TESTING.md](../AB_TESTING.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) · [API_VERSIONING.md](../API_VERSIONING.md) · [TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

---

## Architecture

| Aspect          | Choice |
| --------------- | ------ |
| Package         | `apps/supplier-onboarding-app` |
| Framework       | Expo / React Native |
| Navigation      | Single-screen stack (wizard flow) |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand |
| Real-time       | WebSocket for verification status updates |
| Auth            | Firebase Auth (phone OTP) + `expo-secure-store` |
| Crash Reporting | Sentry (`@sentry/react-native`) |
| Analytics       | `@faltu/analytics` |
| Experiments     | `useExperiment('exp_id')` — see [AB_TESTING.md](../AB_TESTING.md) |
| i18n            | `src/i18n/{locale}.json` — English + Hindi (Phase 2) |
| API Version     | `Accept-Version: 2026-10-01` |
| Key Packages    | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@faltu/analytics`, `expo-image`, `expo-secure-store`, `react-native-reanimated`, `@sentry/react-native` |

---

## Onboarding Flow

```mermaid
graph LR
    A[Phone OTP] --> B[Business Details]
    B --> C[Document Upload]
    C --> D[Bank Verification]
    D --> E[Catalog Setup]
    E --> F[Training]
    F --> G[Go Live]
```

### Steps

| Step | Fields | Verification | TTL |
|---|---|---|---|
| Phone OTP | Phone number | Firebase Auth | 5 min |
| Business Details | Business name, GSTIN, FSSAI license, address | GSTIN API + address lookup | 24h |
| Document Upload | PAN card, cancelled cheque, photos | Manual review (AI pre-check) | 48h |
| Bank Verification | Account number, IFSC | Penny drop via Razorpay | 2 min |
| Catalog Setup | Product list, prices, images | Auto-validation | 24h |
| Training | Platform UI walkthrough | Completion required | 7 days |
| Go Live | Agreement signing | E-sign via eSign API | Instant |

---

## Performance Budgets

| Metric | Target | Measurement |
|---|---|---|
| Cold start | < 2.0s | Sentry `app.startup` |
| Screen transition | < 300ms p95 | Sentry `screen.transition` |
| JS bundle | < 12MB | Metro bundle size |
| Image load (4G) | < 1.0s | Sentry `image.load` |

---

## States (LEE)

| Screen | Loading | Error | Empty |
|---|---|---|---|
| Step content | Skeleton card | `WErrorState` with retry | N/A |
| Document upload | Progress bar | Retry with specific field error | "Upload documents to continue" |

---

## Security

| Concern | Implementation |
|---|---|
| Auth | Firebase Auth (phone OTP). Session in `expo-secure-store` |
| Certificate pinning | SPKI pinning — Stage 2 (see SECURITY.md) |
| Document storage | Signed S3 URLs with 15 min expiry |
| Bank details | Encrypted at rest via `expo-secure-store`, never logged |
| Rate limiting | 10 OTP requests/hour per phone |

---

## Notifications

| Trigger | Channel | Deep Link |
|---|---|---|
| Document verified | Push | `/onboarding/catalog-setup` |
| Document rejected | Push + SMS | `/onboarding/re-upload` |
| Bank verified | Push | `/onboarding/training` |
| Go live approved | Push + SMS | `/dashboard` |

---

## Image Loading

`expo-image` with progressive JPEG + blurhash preview. Document uploads use `expo-image-picker` with 10MB size cap.

---

## Deep Links

| Route | Screen |
|---|---|
| `/onboarding/step/{step}` | Continue onboarding at specific step |
| `/onboarding/verify-document` | Re-upload rejected document |
| `/dashboard` | Post-onboarding landing |

---

## Testing

| Layer | Tool | Coverage Target |
|---|---|---|
| Unit | Vitest | 90% | |
| Integration | Testcontainers | All API flows |
| E2E (mobile) | Detox | Full onboarding flow |
| E2E (API) | Playwright | Step completion API |

CI gates: unit + typecheck on every commit, integration + E2E on every PR.

---

## Analytics Events

| Event | Properties |
|---|---|
| `onboarding:step_viewed` | `step_name` |
| `onboarding:step_completed` | `step_name`, `duration_ms` |
| `onboarding:document_uploaded` | `document_type`, `file_size_bytes` |
| `onboarding:bank_verified` | `verification_method`, `success` |
| `onboarding:completed` | `total_duration_ms`, `verification_count` |
| `onboarding:abandoned` | `last_step`, `reason` (if available) |
