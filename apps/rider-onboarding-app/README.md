# Rider Onboarding App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Expo UI shell not bundled yet (ADR-032).

| | |
| --- | --- |
| Package | `@faltu/rider-onboarding-app` |
| Platform | mobile |
| Role | `rider_applicant` |
| Phase | 2 |
| Spec | [docs/apps/rider-onboarding-app.md](../../docs/apps/rider-onboarding-app.md) |

## Screens (shell)

- `Welcome`
- `KYC`
- `Documents`
- `Training`
- `Status`

## Capabilities (Stage 1)

- `health`

## Usage

```ts
import { createApp } from '@faltu/rider-onboarding-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/rider-onboarding-app
```
