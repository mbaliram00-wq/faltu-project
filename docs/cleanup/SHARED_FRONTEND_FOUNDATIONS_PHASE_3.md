# Phase 3 — shared frontend foundations audit

**Baseline:** `master` at `2d91edca5577db9f40a3914d9ff44b25ba86872`  
**Scope:** shared API client, shared design tokens, app adoption, package-level test discoverability.  
**Execution:** added package-level test commands to the two existing shared foundations. No app runtime, auth, theme, permission, or UI behavior changed.

## Findings

### 1. Reuse the existing API client; do not create another

`@faltu/api-client` already provides the shared typed HTTP surface used by buyer, restaurant partner, rider, picker, supplier, manager, dark-store, admin and support applications. The mobile apps inspected also use the same package.

**Decision:** keep the current shared client. Do not introduce another fetch wrapper, generated SDK, React Query layer, or app-wide service abstraction in this phase.

Authentication is not uniformly identical across apps: OTP, passkey, refresh-token, cookie and dev-login flows have role-specific behavior. Some apps also call endpoints directly for bootstrap/auth or specialized operations. Do not force those flows into a generic helper until their token, cookie, retry, CSRF, role and error semantics are compared and tested. Keep security-sensitive auth flows explicit.

### 2. Keep shared web and native design tokens

`@faltu/web-tokens` is consumed by all nine web workspaces for CSS tokens and shared component classes. Mobile apps consume its React Native theme export. It is an active shared foundation, not a deletion candidate.

The buyer design-token TypeScript source and web CSS token source have a documented relationship and parity checks. Do not replace this with a new design-system package or copy tokens into each app.

### 3. Package tests existed but package commands were missing

- `packages/api-client/src/api-client.test.ts` exists.
- `packages/modules/web-tokens/tokens.test.ts` exists.
- Root `vitest.config.ts` supports package-local execution from different working directories and discovers `**/*.test.ts`.
- Both package manifests previously exposed build only, so recursive package-level testing did not include these shared packages.

**Change made:** added `"test": "vitest run"` and `vitest@^4.1.10` as a dev dependency to both packages; synchronized their pnpm lockfile importer entries.

## Deliberately not changed

- No shared API methods, retry rules, auth handling, storage, upload or URL behavior changed.
- No CSS variables, theme values, component styles or RN tokens changed.
- No app-level fetch calls were mass-replaced.
- No React Query, state-management, component-library or code-generation dependency was added.
- No role-specific application or workflow was merged.

## Verification status

- Inspected the API client package, tests and README.
- Inspected web token package, CSS/RN exports, parity test and consumer documentation.
- Inspected representative web app entry points and mobile API client wiring.
- Inspected root Vitest config and existing lockfile resolutions.
- Updated two package manifests and matching lockfile importer entries.
- **Not verified locally:** frozen install, package tests, full workspace tests, TypeScript builds, visual regression or device tests. No local checkout/runtime was available in this execution.
- CI must pass before merge. Previous cleanup PRs have had a failed `gate (24)` with no usable job steps/logs; diagnose runner/provisioning independently if it recurs.

## Next recommendation

Phase 4 should audit CI and infrastructure cost from actual workflow definitions, build matrices, caches, image layers and measured runtime usage. Do not remove Redis, Kafka/Redpanda, PostgreSQL, maps or image infrastructure from static dependency counts alone.
