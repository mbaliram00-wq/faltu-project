# Picker Packer App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Expo UI shell not bundled yet (ADR-032).

| | |
| --- | --- |
| Package | `@faltu/picker-packer-app` |
| Platform | mobile |
| Role | `picker` |
| Phase | 1 |
| Spec | [docs/apps/picker-packer-app.md](../../docs/apps/picker-packer-app.md) |

## Screens (shell)

- `PickQueue`
- `Picklist`
- `PackStation`
- `Handoff`
- `Profile`

## Capabilities (Stage 1)

- `orders:list`
- `orders:get`
- `orders:transition`
- `inventory:get`

## Usage

```ts
import { createApp } from '@faltu/picker-packer-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/picker-packer-app
```
