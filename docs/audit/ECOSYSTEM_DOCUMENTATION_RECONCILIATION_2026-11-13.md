# Ecosystem documentation and implementation reconciliation — 2026-11-13

**Status:** Partial — source inventory and documentation reconciliation completed; runtime verification outstanding.  
**Audit mode:** GitHub source/API inspection only. No application source, schema, CI workflow or runtime configuration was changed.

## 1. Executive result

The documentation set is substantial and has a useful source-of-truth hierarchy, but its counts and entry points had drifted:

- The current repository tree contains **24** package directories under `packages/modules/*`, not 23 or 36.
- `apps/backend/monolith/src/server.ts` imports **22** distinct `@faltu/modules/*` package namespaces. An import is not proof that a package owns an HTTP mount, that all its behavior is reachable, or that it is production-ready.
- There are **20** direct application workspaces: 9 web, 9 mobile, and 2 TypeScript domain shells (`buyer-app`, `delivery-app`).
- The backend has two workspaces: the Express monolith and the WebSocket gateway.
- The product boundary remains restaurant delivery and grocery / quick commerce only.

The main source of confusion was mixing directory counts, package imports, mounted HTTP routers, libraries, UI workspaces and feature-completion claims into one “live modules” number.

## 2. Audited source snapshot

| Item | Evidence |
|---|---|
| Repository | `mbaliram00-wq/faltu-project`, private; GitHub access and write permission verified |
| Branch inspected | `master` |
| Repository tree snapshot | `cdf177b71ad67bb1a882a4e762629ff332b31f16` |
| Monolith composition source | `apps/backend/monolith/src/server.ts`, blob `864af207c4ed2c44b6a60cfed5eadfc8bab8f7b3` |
| Root scripts | `package.json`, package manager `pnpm@10.33.0` |
| Workspace globs | `pnpm-workspace.yaml`: `apps/*`, `apps/backend/*`, `packages/**/*` |
| CI definition | `.github/workflows/ci.yml` |

The tree contains 2,540 file entries at the audited snapshot. Package and workspace counts below were derived from paths containing the corresponding `package.json` manifests.

## 3. Package inventory

### 3.1 All 24 module package directories

`ads`, `cart`, `catalog`, `compliance`, `config`, `darkstore`, `dispatch`, `eta`, `event-bus`, `images`, `inventory`, `map-match`, `moderation`, `notification`, `order`, `payment`, `payout-settlement`, `returns`, `rider-onboarding`, `risk-engine`, `supplier`, `support`, `web-tokens`, `webhooks`.

### 3.2 The 22 module namespaces imported by the monolith

`ads`, `cart`, `catalog`, `compliance`, `config`, `darkstore`, `dispatch`, `eta`, `event-bus`, `images`, `inventory`, `map-match`, `moderation`, `notification`, `order`, `payment`, `payout-settlement`, `returns`, `risk-engine`, `supplier`, `support`, `webhooks`.

### 3.3 Two directories not imported by the monolith composition root

- **`rider-onboarding`:** a package-level, policy-neutral lifecycle state-machine scaffold exists. The monolith does not import it. The audited application tree has no `rider-onboarding-app` workspace. Do not call this a live KYC/onboarding API or rider eligibility gate.
- **`web-tokens`:** shared frontend design-token and component-style package. Its absence from backend imports is expected and does not make it dead code.

Some imported packages are provider, library or injected capabilities (for example ETA, event-bus and risk-engine). Do not translate 22 imports into “22 mounted routes” or “22 completed domains.” Use the composition source and API contract matrix for exact routing.

### 3.4 Mounted HTTP routers are not the same as module imports

The current `server.ts` source composes router-bearing modules at these mount boundaries:

- `/orders`, `/payments`, `/inventory`, `/notifications`, `/compliance`, `/payouts`, `/dispatch`
- `/darkstore`, `/supplier`, `/ads`, `/returns`, `/support`, `/map-match`
- `/images`, `/config`, `/webhooks`, `/moderation`, `/cart`, `/favorites`
- Catalog router mounted at the root, exposing documented paths including `/stores`, `/catalog/search` and store-scoped routes.

That is 19 router-bearing package imports. `eta`, `event-bus` and `risk-engine` are imported as capability/provider/producer-consumer packages, not standalone HTTP routers. The monolith also mounts local handlers such as `/assistant`, `/ai` and `/spark`; those are not extra `packages/modules/*` packages.

The prior API matrix footer incorrectly listed `/cart`, `/dispatch` and `/auth/refresh` as out of contract even though they are mounted/documented. It has been corrected to distinguish exact absent path patterns (`/v1/*`, generic `/catalog` and `/search` roots, `/users`, `/picker` and `/logistics`) from the supported concrete routes. The canonical mount inventory is now in [BACKEND_CANONICAL.md](../BACKEND_CANONICAL.md); individual paths and auth rules remain in [API_CONTRACT_MATRIX.md](../API_CONTRACT_MATRIX.md) and [openapi.yml](../openapi.yml).

## 4. Application workspace inventory

The 20 direct `apps/*` package manifests are:

| Surface family | Workspaces |
|---|---|
| Buyer | `buyer-mobile`, `buyer-web`, `buyer-app` |
| Restaurant partner | `restaurant-mobile`, `restaurant-web` |
| Delivery / rider | `delivery-mobile`, `delivery-app`, `rider-web` |
| Store operations | `picker-mobile`, `picker-web`, `dark-store-mobile`, `dark-store-web`, `manager-mobile`, `manager-web` |
| Administration | `admin-mobile`, `admin-web` |
| Support | `support-mobile`, `support-web` |
| Supplier | `supplier-mobile`, `supplier-web` |

Counts: 9 web workspaces, 9 mobile workspaces, and 2 TypeScript domain shells. This is a directory/workspace inventory only; it does not grade individual screens, app completeness, build state, role security or physical-device acceptance.

Backend workspaces are `apps/backend/monolith` and `apps/backend/ws-gateway`.

## 5. CI and verification truth

The root `package.json` currently defines:

- `pnpm verify`: build packages, typecheck, unit coverage, buyer-mobile TSX tests, app coverage, lint, full build, workspace checks, API-contract checks, hook-order checks, migration-chain checks and docs checks.
- `pnpm check:monorepo`: workspace, API contract, environment-doc, hook-order, docs and migration-chain checks. This is not a substitute for the full `verify` pipeline.
- `pnpm test:integration`: the Vitest integration configuration; repository guardrails require a dedicated disposable test database.
- `pnpm check:docs`: `bash docs/scripts/check-docs.sh`.

The CI workflow defines a full gate, PostgreSQL/Redis integration, Docker builds and a required aggregate. The Expo Android matrix is conditional on SDK58 upgrade PRs. Workflow YAML proves what is configured, not that the jobs executed.

The available GitHub combined commit-status query for the audited docs snapshot returned no statuses. The available commit-workflow lookup is limited to PR-triggered runs and returned no runs for that snapshot. Those observations are not proof that no workflow of any kind exists or ran.

Issue [#54 — CI runner allocation](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open as of the audit. Its recorded failure evidence describes jobs ending before runner assignment/step execution (`runner_id: 0`, empty runner name, `steps: []`). This is a scheduler/runner-level blocker, not evidence that TypeScript or application tests failed. The cause is not established by the available data.

**Verification not performed:** no local checkout, dependency install, project command, test, build, disposable database, staging API call, workflow rerun or physical-device test was run during this audit. Do not mark any check as passing based on this document.

## 6. Documentation defects identified and corrected

| File | Defect | Action |
|---|---|---|
| `docs/modules/README.md` | 23-package count; omitted `rider-onboarding`; stale verification revision | Updated to 24 directories, 22 imports, and explicit scaffold/token-package distinctions |
| `docs/MONOREPO.md` | 36-module count, stale workspace-glob guidance, incomplete verify command description | Corrected package count, workspace model and command composition |
| Root `README.md` | Core-module list could be mistaken for a complete inventory; duplicate verify command | Clarified that it is the core subset and linked the 24-directory inventory |
| `docs/IMPLEMENTATION_STATUS.md` | Last update and package/workspace inventory lagged the current tree | Added 2026-11-13 source inventory addendum and CI evidence caveat |
| `docs/README.md` | Swiggy research links and current reconciliation report missing from the index | Added research references and audit navigation |
| `docs/research/swiggy-ecosystem/README.md` | Research status overstated; old 23-module/parity claim was not a current source audit | Marked Partial, separated APK evidence date from documentation review date, removed broad parity claim |
| `docs/research/swiggy-ecosystem/FALTU_GAP_MATRIX.md` | Earlier “live/absent” claims could be read as runtime certification | Reframed around source, wiring, authored tests, executed evidence and explicit unknowns |

The Swiggy research corpus remains useful as historical client-artifact evidence and dated public engineering disclosures. It is not a source of truth for Faltu runtime behavior. Private Swiggy APIs, database design, dispatch internals and service topology remain unknown unless directly published.

## 7. Product and architecture decisions

1. Preserve the modular monolith. Do not split services to imitate Swiggy's historical microservice scale.
2. Keep Food and Grocery as separate fulfilment modes with distinct menu/stock, preparation/picking, availability and recovery rules.
3. Keep buyer, restaurant partner, picker/dark-store, rider, support, manager, supplier and admin workflows explicit; workspace existence is not workflow acceptance.
4. Treat serviceability, price, stock, payment/refund, order state, dispatch and GPS as authoritative-data concerns. AI output may assist interpretation but must not invent business truth.
5. Do not add dine-in, reservations, events, travel, train ordering, rides, pharmacy or unrelated verticals.
6. Defer membership, loyalty, broader ads and other monetization features until contribution margin, redemption cost, fraud exposure and operating capacity justify them.

## 8. Priority execution queue

| Priority | Workstream | Exit evidence |
|---|---|---|
| P0 | Restore actionable GitHub Actions runner execution | Exact-head gate, integration, Docker and required aggregate expose assigned runners and step logs |
| P0 | Reconcile release truth | Run `pnpm check:monorepo` and `pnpm verify`; preserve command, revision, exit code and artifacts |
| P0 | Buyer/restaurant/grocery/rider lifecycle | Executed E2E across payment, stock, acceptance, pick/pack, assignment, delivery proof, cancellation and recovery |
| P0 | Financial and inventory integrity | Isolated PostgreSQL concurrency/replay tests for holds, payments, refunds, payouts and replenishment |
| P1 | Rider eligibility and partner onboarding | Approved data model, privacy controls, store/role authorization and dispatch gate; do not expose the existing scaffold as a feature |
| P1 | Role-app readiness | Per-app task acceptance, negative authorization, offline, process-death, localization, accessibility and low-end-device checks |
| P2 | Search and ETA improvements | Query/ETA baselines, catalog-grounded evaluation and regional/operational measurements before model or infrastructure expansion |
| P3 | Membership/ads/loyalty expansion | Documented contribution-margin and fraud-risk case |

## 9. Reusable audit rule

For every capability, record the strongest evidence level actually reached:

1. Directory/package exists.
2. Source implementation exists.
3. Composition root/caller wires it.
4. Route or screen exposes it with the intended authorization boundary.
5. Tests are authored.
6. Tests execute successfully on the exact revision.
7. Staging/production operational evidence exists.
8. Physical-device acceptance exists where relevant.

Never collapse these states into a single “live” badge. A file, import, route, screen, test file or merged pull request alone does not prove production readiness.
