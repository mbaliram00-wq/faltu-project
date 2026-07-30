# Crash Reporting & Monitoring

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


Cross-cutting crash reporting framework for all 9 mobile apps. Uses Sentry (`@sentry/react-native`) for error tracking,
symbolication, and release health monitoring.

---

## Architecture

```
Mobile App
    │
    ├── @sentry/react-native (SDK)
    │       ├── Captures: native crashes, JS exceptions, ANRs (Android)
    │       ├── Context: device, OS, app version, user ID, breadcrumbs
    │       ├── PII scrubbing: phone, email, address stripped before send
    │       └── Offline queue: events stored locally, flushed on reconnect
    │
    ├── Error Boundary (React component)
    │       └── Catches render errors → logs to Sentry → shows fallback UI
    │
    └── Manual capture
            └── analytics.recordError(new Error("..."))
```

```
Sentry Dashboard
    │
    ├── Release Health (crash-free rate per version)
    ├── Issue Tracking (grouped by error fingerprint)
    ├── Performance (span tracing for key flows)
    ├── Alerts (PagerDuty / Slack on threshold breach)
    └── Source Maps (uploaded via sentry-cli at build time)
```

---

## SDK Configuration

### `@sentry/react-native` Setup

```typescript
import * as Sentry from '@sentry/react-native';

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV || 'development', // production, staging, development
  release: process.env.EXPO_PUBLIC_APP_VERSION,
  dist: process.env.EXPO_PUBLIC_BUILD_NUMBER,

  // PII scrubbing
  beforeSend(event) {
    // Remove PII from event context
    if (event.user) {
      delete event.user.email;
      delete event.user.ip_address;
      delete event.user.phone;
    }
    // Remove request body (may contain PII)
    if (event.request?.data) {
      delete event.request.data;
    }
    return event;
  },

  // Sampling
  tracesSampleRate: 0.2, // Performance tracing: 20%
  profilesSampleRate: 0.1, // Profiling: 10%
  initialScope: {
    tags: { app_name: 'buyer-app' },
  },
});

// Attach user context after auth
Sentry.setUser({ id: pseudonymizedUserId });
```

### Env Var: `EXPO_PUBLIC_SENTRY_DSN`

| Environment | Sentry DSN                     | Source              |
| ----------- | ------------------------------ | ------------------- |
| Development | Empty string (Sentry disabled) | `.env` (gitignored) |
| Staging     | Staging project DSN            | GCP Secret Manager  |
| Production  | Production project DSN         | GCP Secret Manager  |

---

## Per-App Configuration

| App                    | Sentry DSN Required | Error Boundary     | Key Tags                           |
| ---------------------- | ------------------- | ------------------ | ---------------------------------- |
| buyer-app              | Yes                 | `AppErrorBoundary` | `app_name: buyer-app`              |
| delivery-app           | Yes                 | `AppErrorBoundary` | `app_name: delivery-app`           |
| picker-packer-app      | Yes                 | `AppErrorBoundary` | `app_name: picker-packer-app`      |
| kitchen-app            | Yes                 | `AppErrorBoundary` | `app_name: kitchen-app`            |
| support-agent-app      | Yes                 | `AppErrorBoundary` | `app_name: support-agent-app`      |
| manager-app            | Yes                 | `AppErrorBoundary` | `app_name: manager-app`            |
| admin-app              | Yes                 | `AppErrorBoundary` | `app_name: admin-app`              |
| partner-app | Yes                 | `AppErrorBoundary` | `app_name: partner-app` |
| dark-store-app         | Archived             | —                  | —                                  |

**Exception:** Development builds (`EXPO_PUBLIC_APP_ENV=development`) disable Sentry to avoid noise.

---

## Error Grouping & Fingerprinting

### Default Grouping

Sentry groups errors by:

- Error type + message
- Stack trace fingerprint
- File/module name

### Custom Fingerprints (overrides)

```typescript
// Network errors — group by status code, not URL
Sentry.withScope((scope) => {
  scope.setFingerprint(['network-error', statusCode.toString()]);
  Sentry.captureException(error);
});

// API timeout errors
Sentry.withScope((scope) => {
  scope.setFingerprint(['api-timeout', endpoint]);
  Sentry.captureException(error);
});
```

### Error Severity Levels

| Level     | Meaning                              | Example                                         | Alert                       |
| --------- | ------------------------------------ | ----------------------------------------------- | --------------------------- |
| `fatal`   | App crash, unrecoverable             | Native crash, OOM, ANR                          | PagerDuty (production only) |
| `error`   | Recoverable error, degraded UX       | API call failed after retries, payment declined | Slack #alerts               |
| `warning` | Non-critical, expected in some cases | Image load failure, slow network                | No alert                    |
| `info`    | Breadcrumb, user action log          | Navigation change, feature flag toggled         | No alert                    |

---

## Crashing Events to Track

### Automatic (captured by SDK)

| Event                          | Severity | Notes                                |
| ------------------------------ | -------- | ------------------------------------ |
| Native crash (iOS)             | fatal    | Mach exception, SIGSEGV, SIGABRT     |
| Native crash (Android)         | fatal    | Java/Kotlin unhandled exception, ANR |
| JavaScript unhandled rejection | error    | `unhandledrejection` event           |
| JavaScript exception           | error    | `ErrorBoundary` caught render error  |
| ANR (Android)                  | fatal    | App not responding > 5s              |

### Manual (explicit capture)

| Scenario                                   | Capture Point                     | Severity |
| ------------------------------------------ | --------------------------------- | -------- |
| API call fails after 3 retries             | `ResilientHttpClient` catch block | error    |
| Payment webhook verification fails         | `WebhookOrchestrator`             | error    |
| Barcode scan returns unexpected format     | `ScannerService`                  | warning  |
| Firestore listener disconnects with error  | `onSnapshot` error callback       | error    |
| Deep link URL cannot be parsed             | `DeepLinkHandler`                 | warning  |
| Image load fails (not network)             | `expo-image` `onError`            | warning  |
| AsyncStorage read/write fails              | Storage wrapper catch             | error    |
| Location permission denied                 | `LocationService`                 | warning  |
| Background fetch fails 3 consecutive times | `BackgroundTask`                  | error    |

---

## Breadcrumbs

Breadcrumbs provide context around crash events. Sentry auto-captures:

- Navigation events (screen transitions)
- Network requests (URL, method, status code)
- User interactions (button taps)
- Console logs

### Custom Breadcrumbs

```typescript
import * as Sentry from '@sentry/react-native';

// Add breadcrumb before risky operation
Sentry.addBreadcrumb({
  category: 'checkout',
  message: 'Initiating payment with Razorpay',
  level: 'info',
  data: { order_id: 'ord_123', amount: 349 },
});
```

### Breadcrumb Policy

| Category          | Auto/Manual                   | Max Events      |
| ----------------- | ----------------------------- | --------------- |
| Navigation        | Auto                          | 50 per session  |
| Network requests  | Auto                          | 100 per session |
| User interactions | Auto                          | 30 per session  |
| Console.log       | Auto (disabled in production) | 20 per session  |
| Business events   | Manual (add in key flows)     | 20 per session  |

---

## Release Health & Crash-Free Rate

### Targets

| Metric                        | Target  | Warning | Critical |
| ----------------------------- | ------- | ------- | -------- |
| Crash-free session rate       | > 99.5% | < 99.0% | < 98.0%  |
| Crash-free user rate          | > 99.0% | < 98.0% | < 96.0%  |
| ANR rate (Android)            | < 0.5%  | > 1.0%  | > 2.0%   |
| New issue count (per release) | < 5     | > 10    | > 20     |

### Release Health Dashboard

```
Release: buyer-app@1.2.3 (build 456)
─────────────────────────────────────
Crash-free sessions:  99.7%  ▲ 0.2%
Crash-free users:     99.3%  ▲ 0.1%
ANR rate:             0.3%   ▼ 0.1%
Total sessions:       142,350
Affected users:       987
New issues:           3       ▼ 2 from 1.2.2

Top Issues:
  1. TypeError: undefined is not an object (evaluating 'order.items.map')    245 sessions
  2. Network request failed: POST /v1/payments/webhook                       89 sessions
  3. RangeError: Maximum call stack size exceeded (navigation loop)          34 sessions
```

### Release Adoption Gate

| Gate                 | Threshold                                  | Action                         |
| -------------------- | ------------------------------------------ | ------------------------------ |
| Beta                 | < 48h, crash-free > 99.0%                  | Proceed to staged rollout      |
| Staged rollout (10%) | Crash-free > 99.5%, no new critical issues | Expand to 25%                  |
| Staged rollout (25%) | Crash-free > 99.5%, no new issues          | Expand to 50%                  |
| Staged rollout (50%) | Crash-free > 99.5%, < 5 new issues total   | Full release                   |
| **Rollback trigger** | Crash-free < 98.0% OR critical issue found | Auto-rollback via feature flag |

---

## Source Maps & Symbolication

### Upload Pipeline

Every production build uploads source maps to Sentry:

```bash
# Build + upload (CI/CD pipeline step)
sentry-cli releases new buyer-app@1.2.3
sentry-cli releases set-commits buyer-app@1.2.3 --auto
eas build --platform ios --profile production
sentry-cli releases files buyer-app@1.2.3 upload-sourcemaps ./dist
sentry-cli releases finalize buyer-app@1.2.3
```

### Hermes (Android)

Android uses Hermes bytecode. Source maps require extra step:

```bash
# Hermes source map generation
npx react-native bundle --platform android --dev false --entry-file index.js \
  --bundle-output main.jsbundle --sourcemap-output main.jsbundle.map

# Upload to Sentry
sentry-cli releases files buyer-app@1.2.3 upload-sourcemaps \
  --dist 456 --rewrite ./main.jsbundle ./main.jsbundle.map
```

---

## Alerting

| Trigger                                             | Channel            | Response Time | Action                  |
| --------------------------------------------------- | ------------------ | ------------- | ----------------------- |
| Crash-free rate < 99.0% in last 1h                  | PagerDuty + Slack  | < 15 min      | On-call investigates    |
| New critical issue detected (fatal, > 100 sessions) | Slack #alerts      | < 1 hr        | Assign to team          |
| New issue per release > 10                          | Slack #engineering | < 4 hr        | Review in standup       |
| Sentry quota > 80%                                  | Slack #infra       | < 24 hr       | Adjust sampling         |
| Error count spike > 5× baseline                     | PagerDuty + Slack  | < 15 min      | Auto-create Jira ticket |

---

## Implementation Checklist (Per App)

- [ ] Sentry DSN configured in `.env` for production and staging
- [ ] `sentry-cli` setup in CI/CD for source map upload
- [ ] `ErrorBoundary` wrapping root navigation
- [ ] `beforeSend` PII scrubbing callback configured
- [ ] User context attached after authentication
- [ ] Custom breadcrumbs added for key flows (checkout, payment, order placement)
- [ ] Manual error capture for API retry failures, deep link parsing, barcode scan
- [ ] Release health dashboard reviewed: crash-free rate, top issues, affected users
- [ ] Hermes source map upload verified for Android
- [ ] Alert thresholds configured in Sentry
