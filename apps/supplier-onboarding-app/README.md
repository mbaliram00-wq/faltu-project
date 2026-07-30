# Supplier Onboarding App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Expo UI shell not bundled yet (ADR-032).

| | |
| --- | --- |
| Package | `@faltu/supplier-onboarding-app` |
| Platform | mobile |
| Role | `supplier_applicant` |
| Phase | 3 |
| Spec | [docs/apps/supplier-onboarding-app.md](../../docs/apps/supplier-onboarding-app.md) |

## Screens (shell)

- `Welcome`
- `BusinessKYC`
- `CatalogUpload`
- `Contract`
- `Status`

## Capabilities (Stage 1)

- `health`

## Usage

```ts
import { createApp } from '@faltu/supplier-onboarding-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/supplier-onboarding-app
```
