# Rider Onboarding App

**Last Updated:** 2026-07-24
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Expo/Vite UI not bundled yet.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Mobile (Expo/React Native) — lightweight single-purpose app for document upload, KYC, and verification.

A dedicated app for rider registration and onboarding. Kept separate from delivery-app because: (a) onboarding is a
one-time event with different security/auth requirements, (b) delivery-app is mission-critical and must not carry
onboarding bloat, (c) the verification workflow involves third-party SDKs (DigiLocker, OCR, liveness detection) that
should not touch the delivery surface.

Industry pattern: Blinkit "Captain" onboarding app, DoorDash Dasher onboarding portal, Uber driver onboarding flow.

**Cross-cutting references:** [SECURITY.md](../SECURITY.md) · [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

**Build phase:** Phase 2 (Foundation) — must be live before rider fleet scales beyond 50 riders.

---

## Architecture

| Aspect          | Choice                                                                                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package         | `apps/rider-onboarding-app`                                                                                                                                        |
| Platform        | Mobile (Expo/React Native)                                                                                                                                        |
| Framework       | Expo (React Native)                                                                                                                                               |
| Navigation      | Single stack (wizard-based — no tabs, no sidebar)                                                                                                                 |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                                                                                    |
| Real-time       | None — onboarding is request/response                                                                                                                             |
| Auth            | Firebase Auth (phone OTP) + `expo-secure-store`. Device-bound session (IMEI binding from day one)                                                                 |
| Crash Reporting | Sentry (`@sentry/react-native`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                                                                 |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                                                                           |
| i18n            | `src/i18n/{locale}.json` — 13 locales, ICU MessageFormat                                                                                                          |
| Key Packages    | `@faltu/api-client`, `@faltu/types`, `@faltu/analytics`, `expo-image`, `expo-document-picker`, `react-native-reanimated`, `expo-camera`, `expo-secure-store`, `@sentry/react-native` |

---

## Performance Budgets

| Metric                      | Target (p95) | Measurement                         |
| --------------------------- | ------------ | ----------------------------------- |
| Cold start (fresh install)  | < 2.0s       | Metro profiler + Sentry tracing     |
| Warm start                  | < 600ms      | Metro profiler                      |
| Document upload (10 MB)     | < 5.0s       | `expo-document-picker` + Sentry     |
| Liveness detection (photo)  | < 3.0s       | `expo-camera` capture callback      |
| Screen transition (wizard)  | < 300ms      | `react-native-reanimated` profiler  |
| JS bundle size (iOS)        | < 8MB        | Metro bundle analyzer               |
| JS bundle size (Android)    | < 6MB        | Metro bundle analyzer               |
| Memory (max, full wizard)   | < 150MB      | Xcode Instruments / Android Profiler|

---

## Key Screens

| Screen               | Route              | LEE States                                                                              | Analytics                                  |
| -------------------- | ------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------ |
| Welcome / Language   | `Welcome`          | `WSkeleton` for splash, `WErrorState` on locale detection failure                       | `onboarding:started` (lang)                |
| Phone Verification   | `VerifyPhone`      | `WSkeleton` for OTP input, `WErrorState` on SMS failure, `WEmptyState` (rate-limited)   | `onboarding:phone_verified`                |
| Document Upload      | `Documents`        | `WSkeleton` for upload progress, `WErrorState` on upload failure, retry per document    | `onboarding:document_uploaded` (type)      |
| Liveness Check       | `Liveness`         | `WSkeleton` for camera init, `WErrorState` on camera failure, timeout error             | `onboarding:liveness_completed`            |
| Training Videos      | `Training`         | `WSkeleton` for video list, `WErrorState` on video load failure, `WEmptyState`          | `onboarding:training_started`              |
| Background Check     | `BackgroundCheck`  | `WSkeleton` for check status, `WErrorState` on check failure                            | `onboarding:background_submitted`          |
| Bank Details         | `BankInfo`         | `WSkeleton` for form load, `WErrorState` on IFSC validation failure                     | `onboarding:bank_details_submitted`        |
| Review & Submit      | `Review`           | `WSkeleton` for summary load, `WErrorState` on submission failure                        | `onboarding:submitted`                     |
| Status               | `Status`           | `WSkeleton` for status fetch, `WErrorState` on status failure, `WEmptyState` "Not found" | `onboarding:status_viewed`                 |

---

## Onboarding Flow

```
1. Welcome Screen (language selection)
       │
2. Phone Verification (OTP via Firebase Auth)
       │
3. Personal Information (name, DOB, address)
       │
4. Document Upload
       ├── Aadhaar (front + back) — DigiLocker verification
       ├── PAN Card
       ├── Driving License (front + back)
       ├── Vehicle RC (if providing own vehicle)
       └── Bank account passbook / cancelled cheque
       │
5. Liveness Check (selfie video with randomized head movements)
       │
6. Background Check (automated police verification via service partner)
       │
7. Training (required video modules + quiz)
       ├── Safe driving (5 min)
       ├── Food handling & hygiene (3 min)
       ├── WerOne app navigation (4 min)
       ├── Customer service basics (3 min)
       └── Quiz (80% pass required)
       │
8. Bank Details (account number, IFSC, UPI ID)
       │
9. Review & Submit → Status: PENDING_VERIFICATION
       │
10. Verification (1-3 business days)
       ├── APPROVED → download delivery-app
       └── REJECTED → reason with re-appeal option
```

---

## Screen States (LEE)

### Critical LEE Rules

1. **Document upload must survive backgrounding** — if app goes to background during upload, resume from last checkpoint.
2. **Camera permission denied** — graceful fallback with explanation ("We need camera for document scan"). If denied
   twice, show manual entry option.
3. **Liveness check timeout** — if rider doesn't complete within 60s, retry with simplified instructions.
4. **Network loss mid-upload** — file chunk checkpointing. Resume on reconnect, do not restart.
5. **Exit confirmation** — if rider navigates back during an active upload, confirm: "Leave? Your progress will be saved."

---

## Crash Reporting

```typescript
Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  release: process.env.EXPO_PUBLIC_APP_VERSION,
  tracesSampleRate: 0.2,
});

Sentry.setUser({ id: pseudonymizedRiderId });
```

### Manual Captures

| Scenario                              | Capture Point                      | Severity |
| ------------------------------------- | ---------------------------------- | -------- |
| Document upload fails after 3 retries | Upload service catch               | error    |
| Liveness SDK crashes                  | Camera error boundary              | fatal    |
| DigiLocker verification fails         | Aadhaar verification catch         | warning  |
| Background check service timeout      | Background check API timeout       | error    |
| IFSC validation fails persistently    | Bank details validator             | warning  |

---

## Document Upload Strategy

### Supported Documents

| Document        | Accepted Formats | Max Size | Verification Method        |
| --------------- | ---------------- | -------- | -------------------------- |
| Aadhaar         | JPG, PNG, PDF    | 10 MB    | DigiLocker API + OCR       |
| PAN Card        | JPG, PNG, PDF    | 5 MB     | OCR + format validation    |
| Driving License | JPG, PNG, PDF    | 10 MB    | OCR + format validation    |
| Vehicle RC      | JPG, PNG, PDF    | 10 MB    | OCR + format validation    |
| Bank Document   | JPG, PNG, PDF    | 5 MB     | IFSC code + bank validation|

### Upload Pipeline

```
Rider selects document → camera/gallery picker
       │
   Compress (JPEG quality 80%, max 2048px)
       │
   Upload to presigned S3 URL (chunked if > 5 MB)
       │
   Server-side: OCR extraction → data validation → DigiLocker verification (Aadhaar only)
       │
   Result: verified / rejected (reason) / manual review
```

- All uploads use presigned S3 URLs (no document data through app server)
- Documents stored encrypted at rest (AES-256)
- Retention: 7 years post-deactivation (regulatory compliance)

---

## Liveness Detection

Third-party liveness SDK (FaceNet-based or provider like Jumio/Onfido):

- Randomized head movement prompts (turn left, blink, smile)
- 3-5 second video capture per prompt
- Anti-spoofing: texture analysis, depth estimation, motion verification
- Fallback: if liveness fails 3 times → flag for manual video call verification
- No face data stored after verification — only liveness score and verification ID

---

## Background Check

Integrated with third-party background verification service:

- Criminal record check (court records, police database)
- Address verification (physical or digital)
- Previous employment verification (if applicable)
- Status: `CLEAR` / `PENDING` (manual review) / `FLAGGED`
- TAT: 1-3 business days
- Rider notified via SMS when check completes

---

## Training Module

Required video modules with progress tracking:

| Module                    | Duration | Quiz Pass Required |
| ------------------------- | -------- | ------------------ |
| Safe Driving              | 5 min    | 80%                |
| Food Handling & Hygiene   | 3 min    | 80%                |
| WerOne App Navigation     | 4 min    | 80%                |
| Customer Service Basics   | 3 min    | 80%                |
| Emergency Procedures      | 3 min    | 80%                |

- Videos hosted on CDN (Cloudflare Stream or Mux)
- Offline download supported for low-connectivity areas
- Quiz questions randomized to prevent answer sharing
- Retry allowed after 24 hours

---

## Verification Status States

```
PENDING_DOCUMENTS → DOCUMENTS_SUBMITTED → UNDER_REVIEW → APPROVED
                                            ↓
                                        REJECTED → rider can re-appeal with corrected docs
                                            ↓
                                        MORE_INFO_NEEDED → rider uploads additional docs

APPROVED → rider receives FCM: "Welcome to WerOne! Download the delivery app to start earning."
REJECTED → rider receives FCM: "Verification incomplete — reason: [reason]. Tap to re-submit."
```

---

## Security

| Layer                | Implementation                                                     |
| -------------------- | ------------------------------------------------------------------ |
| Auth                 | Firebase Auth phone OTP + device binding (IMEI lock)               |
| Document storage     | AES-256 at rest, presigned S3 URLs (no data through app server)    |
| PII masking          | Aadhaar number masked in logs (last 4 digits only)                 |
| Rate limiting        | 3 upload attempts per document per hour                            |
| Session management   | Session expires on app close (must re-auth for sensitive operations)|
| Anti-tamper          | Documents require live photo within app (no gallery upload for Aadhaar/license) |

---

## App-Specific Patterns

### DigiLocker Integration (Aadhaar Verification)

- Rider selects "Verify via DigiLocker" → OAuth flow to DigiLocker → Aadhaar XML issued
- XML parsed server-side → name, DOB, gender, masked Aadhaar extracted
- Selfie matched against DigiLocker photo (liveness + face match)
- Fallback: upload photo of physical Aadhaar card (manual review)

### Device Binding & IMEI Locking

- On first successful login, capture device fingerprint (IMEI/MEID, device model, OS version)
- All subsequent auth requests verified against registered device
- Multiple devices per rider allowed (max 2) — must be explicitly registered
- Device change triggers SMS OTP + existing device notification
- Prevents account sharing and multi-accounting (SHIELD Device ID pattern)

### Re-Appeal & Re-Verification

- Rejected riders can re-upload corrected documents within 30 days
- Re-appeal enters priority queue (24h TAT vs 72h fresh)
- After 30 days, profile purged (GDPR/DPDP Act compliance)
- Rider notified via SMS + in-app at every status change

### Escalation to Manual Verification

- Riders who fail liveness check 3x or whose documents trigger manual review flags
- Scheduled video call with onboarding team (Calendly API)
- Agent reviews documents + verifies identity via live video
- Result: approved (manual override) or permanently rejected

---

## Notifications

| Trigger                  | Channel    | Display                                        | Analytics                               |
| ------------------------ | ---------- | ---------------------------------------------- | --------------------------------------- |
| OTP sent                 | SMS        | —                                              | `onboarding:otp_sent`                   |
| Documents received       | FCM        | "Documents received — under review"            | `onboarding:documents_received`         |
| Verification approved    | FCM + SMS  | "Welcome! Download delivery-app to start"      | `onboarding:approved`                   |
| Verification rejected    | FCM + SMS  | "Verification incomplete — reason + re-appeal" | `onboarding:rejected` (reason)          |
| More info needed         | FCM        | "Please upload additional documents"           | `onboarding:more_info_requested`        |
| Training reminder        | FCM        | "Complete training to activate your account"   | `onboarding:training_reminder`          |
| Background check cleared | FCM        | "Background check cleared — final step"        | `onboarding:background_cleared`         |

---

## Testing

### Unit Tests

| Target                           | Coverage | Tool |
| -------------------------------- | -------- | ---- |
| Document upload state machine    | 100%     | Jest |
| Verification status transitions  | 100%     | Jest |
| Document validation rules        | > 90%    | Jest |
| IFSC code validation             | > 90%    | Jest |

### Integration Tests

| Scenario                               | Infrastructure          | Tool |
| -------------------------------------- | ----------------------- | ---- |
| Document upload → S3 → OCR callback    | Mock S3 + OCR service   | Jest |
| Aadhaar verification → DigiLocker API  | Mock DigiLocker         | Jest |
| Liveness check → Score → Decision      | Mock liveness SDK       | Jest |
| Training quiz → Score → Pass/Fail      | Local state             | Jest |

### E2E Journeys

| # | Journey                                                         | Tool  |
|---| --------------------------------------------------------------- | ----- |
| 1 | Full onboarding flow → Submit → Status PENDING                  | Detox |
| 2 | Document upload → Network loss → Resume → Complete              | Detox |
| 3 | Liveness check → Fail → Retry → Pass                            | Detox |
| 4 | Training videos → Quiz → Fail → Retry after 24h → Pass          | Detox |
| 5 | Rejected → Re-appeal with corrected docs → Under review         | Detox |

---

### A/B Testing

No active experiments in current scope. Experiments may be added post-launch using the [AB_TESTING.md](../AB_TESTING.md) framework (SPRT statistical engine + `useExperiment()` hook).

## Build

```bash
# Development
pnpm eco dev rider-onboarding

# Type-check
pnpm eco typecheck rider-onboarding

# Lint
pnpm eco lint rider-onboarding

# Test
pnpm eco test rider-onboarding

# Production build (iOS)
eas build --platform ios --profile production

# Production build (Android)
eas build --platform android --profile production

# E2E
pnpm eco e2e --app rider-onboarding
```

### CI/CD Gates

| Gate               | When                   | Command                            | Blocking       |
| ------------------ | ---------------------- | ---------------------------------- | -------------- |
| Unit + Integration | Every commit           | `pnpm eco test rider-onboarding`   | Yes            |
| E2E                | Every release          | `pnpm eco e2e --app rider-onboarding` | Yes         |
| Bundle size        | Every release          | Metro analyzer                     | Warning > 8MB  |

### Environment Variants

| Environment | Sentry DSN     | Firebase Project | Document Storage |
| ----------- | -------------- | ---------------- | ---------------- |
| Development | Disabled       | `faltu-dev`      | Dev S3 bucket    |
| Staging     | Staging DSN    | `faltu-staging`  | Staging S3       |
| Production  | Production DSN | `faltu-prod`     | Production S3    |

**Env vars:** See [ENV.md](../ENV.md). `EXPO_PUBLIC_DIGILOCKER_CLIENT_ID` for DigiLocker OAuth integration.
