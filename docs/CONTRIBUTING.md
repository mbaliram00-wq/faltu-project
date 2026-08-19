# Contributing to Faltu

**Last Updated:** 2026-07-25
**Status: Partial**

> Rules for code and docs. Prefer linked live contracts when describing runtime behavior.
> Gate: `pnpm verify` (typecheck, test, lint, build, `check:api-contract`, `check:docs`).

---

## Overview

Faltu is a mission-critical q-commerce platform. Stage 1 changes primarily affect the modular monolith
(`order` / `payment` / `inventory`), shared packages, and ops runbooks.

**Documentation is a first-class engineering artifact.** Follow
[standards/documentation-excellence.md](./standards/documentation-excellence.md).

| Need | Doc |
| --- | --- |
| Live HTTP | [API.md](./API.md) · [openapi.yml](./openapi.yml) |
| Live vs planned | [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) |
| Ship / hotfix | [RELEASE_PROCESS.md](./RELEASE_PROCESS.md) |
| Schema change | [DATA_MIGRATION.md](./DATA_MIGRATION.md) |
| Auth | [AUTHENTICATION.md](./AUTHENTICATION.md) · [AUTHORIZATION.md](./AUTHORIZATION.md) |
| Naming | [NAMING.md](./NAMING.md) · [GOVERNANCE.md](./GOVERNANCE.md) |

**If you only remember four things:**

1. **Always gate before push** — `pnpm verify`
2. **Never use `any`, `console.log`, or empty catch blocks** — these fail CI
3. **Same PR for code + docs when a behavior surface changes** — see [Code and documentation](#code-and-documentation-same-pr)
4. **Never claim Planned features as live** — label `**Status:**` in the first 40 lines; keep API.md aligned with mounts

---

## Code and documentation (same PR)

Documentation is not a follow-up task. Normative standards live in
[standards/documentation-excellence.md](./standards/documentation-excellence.md) and
[standards/documentation-quality.md](./standards/documentation-quality.md) — do not invent a parallel framework.

### When docs are required (behavior-surface rule)

Update docs in the **same PR** only when the change affects something outside the author’s head:

- Public HTTP (routes, request/response contract, errors)
- Environment variables
- Schema / migrations (when operator- or integrator-facing)
- Feature flags
- Deploy / ops behavior
- Authn / authz behavior
- Claims already documented as **Status: Implemented** (or promoting Planned → Partial/Implemented)

### Carve-outs (docs not required)

- Test-only changes
- Lockfile-only dependency bumps
- Pure refactor / rename with **identical** public behavior (unless a documented name or path changes)
- Comment-only or type-only changes with no runtime effect

### Required map (gated surfaces)

When these surfaces change, the minimum docs are fixed:

| Surface changed | Minimum docs |
| --- | --- |
| Public HTTP / API contract | [API.md](./API.md) + [openapi.yml](./openapi.yml) — must pass `pnpm check:api-contract` |
| Environment variables | [`.env.example`](../.env.example) + [ENV.md](./ENV.md) — Stage 1 `getEnv()` keys must pass `pnpm check:env-docs` (also run via `check:docs`) |

All other surfaces under the behavior-surface rule use **judgment**: update the relevant truth doc (e.g. DATA_MODEL,
FEATURE_FLAGS, AUTH*, runbooks, package README, IMPLEMENTATION_STATUS) so the claim stays accurate. “N/A” on the PR
template is only valid when no behavior surface changed.

**Do not:** claim Planned as live, fill ceremony sections for refactors, or add a second documentation manifesto.

Gate: `pnpm verify` (includes `check:workspace`, `check:api-contract`, and `check:docs`).

---

## Development Workflow

```mermaid
flowchart LR
    A[Create Branch] --> B[Implement]
    B --> C[Test Locally<br/>pnpm eco test]
    C --> D[Gate<br/>pnpm verify]
    D --> E{Pass?}
    E -->|Yes| F[Push & PR]
    E -->|No| B
    G --> H{Pass?}
    H -->|Yes| I[Review<br/>≥1 approval]
    H -->|No| F
    I --> J[Resolve Comments]
    J --> K[Merge to main]
    K --> L[Deploy]
```

### Blast Radius Awareness

```mermaid
graph TB
    subgraph High_Cost["High Blast Radius — Gate Required"]
        T[packages/types] --> S[All services + apps]
        D[packages/db / Prisma] --> S
        UI[packages/ui] --> A[All 11 apps]
    end
    subgraph Medium_Cost["Medium Blast Radius"]
        API[packages/api] --> A
        SM[packages/order-state-machine] --> OS[Order Service]
    end
    subgraph Low_Cost["Low Blast Radius"]
        APP[Single app] --> OM[That app only]
        SV[Single service] --> TS[That service only]
    end
```

| Layer | Blast Radius (Stage 1) | What's Required |
| --- | --- | --- |
| `packages/types` | Monolith + modules | Typecheck all consumers; no casual public type breaks |
| `packages/db` (Prisma) | All DB users | Follow [DATA_MIGRATION.md](./DATA_MIGRATION.md); migrate note in PR |
| `packages/utils` | Monolith + modules | Unit tests; auth/error/env changes need doc updates |
| `packages/modules/*` | Mounted HTTP domain | Tests + OpenAPI/matrix/API.md if routes change |
| `apps/backend/monolith` | Public HTTP edge | Integration path + contract checks |
| `apps/backend/ws-gateway` | Realtime fan-out | Health + Redis pub/sub smoke |
| Future apps (`docs/apps/*` only today) | N/A until packages exist | Specs stay **Planned** |

---

## Branch Naming

```
<type>/<short-description>
```

### Valid Types

| Type        | When                                 | Example                            |
| ----------- | ------------------------------------ | ---------------------------------- |
| `feat/`     | New feature or capability            | `feat/rider-surge-detection`       |
| `fix/`      | Bug fix                              | `fix/payment-webhook-dedup`        |
| `refactor/` | Code restructure, no behavior change | `refactor/order-service-cleanup`   |
| `docs/`     | Documentation only                   | `docs/api-reference-update`        |
| `test/`     | Test additions or fixes              | `test/dispatch-scoring-edge-cases` |
| `infra/`    | CI/CD, Docker, tooling               | `infra/pnpm-upgrade-1033`          |

### Rules

- Use **kebab-case** only
- Keep under **50 characters**
- Use the **present imperative** ("add" not "added" or "adding")
- No issue tracker IDs in branch names — reference in the PR description instead

```text
# Good
feat/assignment-eta-cache
fix/redis-deadlock-inventory
docs/adr-034-data-archival

# Bad
bugfix/ORDER-1234-fix          # wrong type prefix
feature/new_dark_store_module   # snake_case
fix/this-is-a-very-long-branch-name-that-describes-too-much  # too long
```

---

## Commit Messages

```
<type>(<scope>): <description>
```

### Format

| Part          | Required | Rules                                                      |
| ------------- | -------- | ---------------------------------------------------------- |
| `type`        | Yes      | One of: `feat`, `fix`, `refactor`, `docs`, `test`, `infra` |
| `scope`       | Yes      | App, service, or package name (kebab-case)                 |
| `description` | Yes      | Imperative mood, ≤ 72 chars, no period                     |

### Examples

```text
feat(order-service): add 90-second acceptance timeout
fix(buyer-app): handle Firestore listener disconnect
refactor(packages/api): consolidate cache tag definitions
docs(api): add payout service endpoints
test(dispatch): add surge scoring edge cases
infra(ci): upgrade pnpm to 10.33.0
```

### Rules

1. **Imperative mood** — "add" not "added" or "adding"
2. **Keep under 72 characters** — the subject line
3. **Scope is mandatory** — always include which service/app/package
4. **No period at end** — the subject line is a title, not a sentence
5. **Body (optional)** — separate from subject with blank line. Use for motivation and trade-offs:

```text
feat(payment): add Razorpay webhook idempotency

IdempotencyKey-based dedup prevents duplicate payment processing
when Razorpay retries webhook delivery. The key is gatewayTxId,
which is deterministic for each payment event.

Trade-off: increases transaction latency by ~5ms for the upsert
check. Accepted because payment safety > speed.
```

> **Why this matters:** These commits feed the auto-generated CHANGELOG and are used by `git bisect` during incident
> investigations. A good commit message can save hours of debugging at 2 AM.

---

## Code Style & Quality

### Automated Enforcement

| Tool                | What It Checks                                      | Run With         |
| ------------------- | --------------------------------------------------- | ---------------- |
| **ESLint**          | Code quality, import order, no `any`                | `pnpm lint`      |
| **Prettier**        | Formatting consistency                              | `pnpm format`    |
| **TypeScript**      | Type safety, no implicit `any`                      | `pnpm typecheck` |
| **AGENTS.md Audit** | Architecture invariants, env docs, service layering | `pnpm verify` |

### Hard Invariants (Fail CI)

These are **not negotiable**. Violations block PRs:

1. **Zero `any`** — no `as any`, no `// @ts-ignore`
2. **Zero `console.log`** — use `@faltu/resilience` structured logger
3. **Zero empty catch blocks** — every catch must either handle or rethrow
4. **Zero hardcoded secrets** — all secrets via env vars, validated at startup
5. **Zero cross-service DB access** — no `prisma.order.*` in catalog service
6. **Zero Firestore writes from services** — Firestore is client-facing only
7. **Zero direct `fetch` in apps** — always use `@faltu/api` RTK Query
8. **Zero card data in app bundle** — use Razorpay SDK (PCI DSS 4.0)

### Pre-commit Hooks (Husky + lint-staged)

```text
*.{js,ts,tsx} → prettier --write, eslint --fix
*.{json,md}   → prettier --write
```

Hooks are installed automatically by `pnpm install`. If they're not running:

```bash
pnpm rebuild husky
npx husky install
```

---

## Pull Request Process

### Before Opening a PR

```mermaid
flowchart TD
    A[Make changes] --> B[pnpm test]
    B --> C{pnpm verify}
    C -->|Pass| D[Push]
    C -->|Fail| A
    D -->|Pass| E[Self-review checklist]
    D -->|Fail| A
    E -->|OK| F[Open PR]
    E -->|Missing| A
```

#### Step 1: Run the Gate

```bash
pnpm verify
```

This runs: `test → typecheck → lint → build → audit`

**Critical rule:** If it fails on **ANY** app (not just yours), you own that regression. Do not push until it passes
everywhere.

> `pnpm eco audit --enforce-delta` (documented in older revisions) no longer exists — the workspace/contract/doc
> invariant checks it described are `pnpm check:monorepo` (`workspace + api-contract + env-docs + docs`), already
> part of `pnpm verify`.

#### Step 2: Self-Review Checklist

- [ ] Zero `any`, zero `console.log`, zero empty catch blocks
- [ ] Behavior-surface docs: [Code and documentation](#code-and-documentation-same-pr) (HTTP → API.md + OpenAPI; env → `.env.example` + ENV.md)
- [ ] All new env vars documented in `.env.example`
- [ ] New types added to `@faltu/types`
- [ ] New endpoints added to `@faltu/api` with correct cache tags
- [ ] Shared package changes have `CHANGELOG.md` entry
- [ ] Order-path changes: append-only transitions, notifications triggered
- [ ] Financial-path changes: idempotency proof included in PR description
- [ ] Tests use `@faltu/testing-utils` providers (Core Five: render, store, router, auth, notifications)
- [ ] Tests use relative paths, not `@/` aliases

### PR Template

Every PR automatically gets the template from `.github/pull_request_template.md`. Fill it out **completely**. The
template covers:

| Section                 | Required | Why                               |
| ----------------------- | -------- | --------------------------------- |
| Description             | Yes      | What and why                      |
| Change type             | Yes      | feat/fix/refactor/docs/test/infra |
| Blast radius            | Yes      | Which services/apps affected      |
| Testing evidence        | Yes      | What was tested and results       |
| Documentation updated   | Yes      | Which docs changed                |
| Security considerations | Yes      | Any security impact               |

> **If the template asks "Updated docs?" and the answer is "N/A" for a change that clearly requires it, the PR gets
> rejected.** There is no appeal.

### Review Expectations

| Reviewer Checks       | For                                                                           |
| --------------------- | ----------------------------------------------------------------------------- |
| Blast radius mapping  | Is the impacted layer accurate? Are downstream consumers considered?          |
| Cache tag correctness | API changes: are cache tags correct? Will stale data be served?               |
| Idempotency proof     | Financial-path: is the idempotency key deterministic? Are there TOCTOU risks? |
| Testing adequacy      | Are edge cases covered? Is the test quality sufficient?                       |
| Security review       | Payment/auth changes: explicit second reviewer required                       |

**Financial-path PRs** (Payment, Payout, Order state) require:

- Explicit idempotency analysis in the PR description
- Test coverage for duplicate/retry scenarios
- Second reviewer from the payments team

**Shared package PRs** (`packages/*`) require:

- Testing evidence for all affected apps (not just your app)
- CHANGELOG.md entry

---

## Merge Requirements

All must be satisfied before merging:

1. `pnpm verify` passes on CI (not just locally) — includes coverage thresholds (85% service.ts, 90% validators.ts, 80% repository.ts), workspace conventions, API-contract, env-docs, docs hygiene
2. At least **1 approval** (2 for financial-path, infrastructure, or Prisma changes)
3. All review comments resolved
4. No new SonarQube blocker or critical issues
5. Branch is up-to-date with `main` (rebased, not merged — linear history)

> **Merge strategy:** Always rebase and merge (`git rebase main`). No merge commits on `main`. This keeps a linear,
> bisectable history.

---

## How to Add a New Item

### New Endpoint

```mermaid
flowchart LR
    A[1. Validators + routes] --> B[2. Mount on monolith]
    B --> C[3. openapi.yml]
    C --> D[4. API.md + matrix]
    D --> E[5. Tests + check:api-contract]
```

1. Implement handlers and Zod validators in `packages/modules/<domain>/src/`
2. Mount the router in `apps/backend/monolith/src/server.ts` if new
3. Update **`docs/openapi.yml`** (paths, schemas, `operationId`, errors)
4. Update **`docs/API.md`** (full endpoint section + examples) and **`docs/API_CONTRACT_MATRIX.md`**
5. Add unit/integration tests
6. Run `pnpm check:api-contract` (also runs in `pnpm verify`)

Follow [standards/api-documentation.md](./standards/api-documentation.md). Do **not** document endpoints that are not mounted.

### New Shared Package

```mermaid
flowchart LR
    A[1. Create directory] --> B[2. Add package.json<br/>@faltu/ scope]
    B --> C[3. Add to pnpm-workspace.yaml]
    C --> D[4. Add to AGENTS.md]
    D --> E[5. pnpm install]
```

1. Create directory in `packages/`
2. Add `package.json` with `@faltu/` scope
3. Add to `pnpm-workspace.yaml` if not already covered by glob
4. Add to `AGENTS.md` Package Registry table
5. Run `pnpm install` to link

### New Service

```mermaid
flowchart LR
    A[1. Create apps/backend/<name>] --> B[2. Add Dockerfile]
    B --> C[3. Add to docker-compose.yml]
    C --> D[4. Proxy route in API Gateway]
    D --> E[5. Port to .env.example]
    E --> F[6. Add to AGENTS.md]
    F --> G[7. Add to API.md]
    G --> H[8. Add to eco.js filter]
```

1. Create directory in `apps/backend/`
2. Add Dockerfile
3. Add to `docker-compose.yml`
4. Add proxy route in API Gateway (`apps/backend/api-gateway/src/app.ts`)
5. Add port to `.env.example`
6. Add to `AGENTS.md` Service Registry table
7. Add to `docs/API.md`
8. Add to `scripts/eco.js` filter list

### New Type

1. Define in `packages/types/src/`
2. Export from package index
3. Run `pnpm eco typecheck` to verify downstream consumers compile
4. If Prisma-related: update schema, run `prisma generate` + `prisma migrate dev`

### New Architecture Decision (ADR)

If your change meets **all three** criteria:

1. Hard to reverse later
2. Surprising to a future reader
3. Result of a genuine trade-off with alternatives

```bash
# Create ADR file from template
cp docs/adr/TEMPLATE.md docs/adr/NNN-your-title.md
```

Update the numbering map in `docs/DECISIONS.md`. See existing ADRs for format. Every ADR must include:

1. **Context** — What problem and why now
2. **Decision** — What was chosen (with code example if applicable)
3. **Consequences** — Positive, negative, and neutral outcomes
4. **Alternatives Considered** — Table of rejected options with rationale
5. **Migration Plan** — If applicable, phased rollout steps

---

## Testing Expectations

| Layer           | Tool               | Required For                       | Coverage Target              |
| --------------- | ------------------ | ---------------------------------- | ---------------------------- |
| **Unit**        | Vitest             | All business logic (`service.ts`)  | ≥ 85% line coverage          |
| **Integration** | Testcontainers     | Repository layer (`repository.ts`) | All CRUD + edge cases        |
| **PACT**        | PACT JS            | New/updated endpoints              | Every consumer contract      |
| **E2E**         | Detox / Playwright | Mobile apps                        | Happy path + error states    |
| **Load**        | k6                 | New endpoints on hot path          | Baselines in LOAD_TESTING.md |
| **Chaos**       | Litmus             | Resilience changes                 | Failure mode validation      |

### Writing Tests

```typescript
// DO: use @faltu/testing-utils providers
import { render, screen } from '@faltu/testing-utils';

// DON'T: use @/ aliases (fails review)
// import { render } from '@/testing-utils';
```

**Core Five providers** from `@faltu/testing-utils`:

| Provider        | Purpose                                    |
| --------------- | ------------------------------------------ |
| `render`        | Component render with all context wrappers |
| `store`         | Redux store with preloaded state           |
| `router`        | Navigation mock with route params          |
| `auth`          | Auth context with configurable role        |
| `notifications` | Toast/snackbar mock                        |

### Test Data

```typescript
// Use factories from @faltu/testing-utils
import { buildOrder, buildUser } from '@faltu/testing-utils/factories';

const order = buildOrder({ status: 'PAYMENT_CONFIRMED' });
```

> **No manual test data.** Always use factories. They handle required fields, relations, and timestamps. Adding a new
> field to a type breaks tests that use factories — that's by design, it forces you to consider the impact.

---

## Doc Update Requirements

| Change Type            | Required Doc Update                                                        |
| ---------------------- | -------------------------------------------------------------------------- |
| New endpoint           | `docs/openapi.yml` + `docs/API.md` + `docs/API_CONTRACT_MATRIX.md` + `pnpm check:api-contract` |
| Docs quality           | [standards/documentation-excellence.md](./standards/documentation-excellence.md) |
| Live vs planned claim  | [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) |
| Architecture decision  | New file in `docs/adr/NNN-title.md` + numbering map in `docs/DECISIONS.md` |
| New failure mode       | `docs/FAILURE_MODES.md`                                                    |
| Setup change           | `docs/SETUP.md`                                                            |
| New service or package | `docs/ARCHITECTURE.md` + `docs/README.md`                                  |
| Incident procedure     | `docs/RUNBOOK.md`                                                          |
| Environment variable   | `docs/ENV.md` (auto-generated, update `.env.example`)                      |

> **Automated docs updates:** Run `pnpm docs:update` to regenerate auto-generated sections (command tables, env vars,
> dev setup). Commit the result alongside your code changes.

---

## Security Considerations

### For Every PR

- **Never log PII** — use `@faltu/resilience` logger which auto-redacts. CI blocks `console.log`
- **Never commit secrets** — `.env`, service account keys, tokens. The `.gitignore` excludes `.env` but manually check
  before `git add`
- **Validate all input** — Zod schemas in `validators.ts`. Every endpoint must validate
- **Use timing-safe comparisons** — for webhook signatures: `crypto.timingSafeEqual`, not `===`

### For Financial-Path PRs (Payment, Payout, Order)

- **Idempotency proof required** — describe how duplicate requests are handled
- **TOCTOU analysis** — identify race conditions and their mitigations
- **PCI DSS compliance** — zero card data in transit, storage, or logs
- **Second reviewer required** — cannot self-certify

### For Auth/Security PRs

- **OWASP Top 10 review** — explicitly address relevant categories
- **DPoP binding** — if adding new token types, bind to client key
- **Rate limiting** — new endpoints need rate limit profiles

---

## FAQ

**Q: My PR was rejected because `pnpm verify` fails on an app I didn't touch. What do I do?**

You own that regression. It means your change broke something downstream. Fix it before re-submitting. If the failure is
pre-existing (not caused by your change), file a separate bug and rebase once it's fixed.

**Q: Can I use `// @ts-ignore` for a quick workaround?**

No. Zero exceptions. If you need to bypass TypeScript, it means your types are wrong — fix the types.

**Q: My branch is behind `main`. Do I merge or rebase?**

Rebase. Linear history is required. `git rebase main` then force-push. Merge commits are not allowed on `main`.

**Q: How do I test a change that affects multiple services?**

Start services locally with `pnpm eco dev` (monolith + WS gateway). Write integration tests that exercise the
cross-service flow. PACT contract tests verify compatibility at the API level.

**Q: Who reviews financial-path PRs?**

The payments team lead + one additional reviewer. The PR description must include idempotency analysis and testing
evidence for retry/duplicate scenarios.

**Q: What if I need to add a new environment variable?**

Add it to `.env.example` with a sensible default or placeholder. Add it to `docs/ENV.md` (auto-generated section is
updated via `pnpm docs:update`). The AGENTS.md audit checks that all env vars in code are documented.

---

## Related Documentation

| Document                                   | Purpose                                 |
| ------------------------------------------ | --------------------------------------- |
| [SETUP.md](SETUP.md)                       | Local development environment setup     |
| [ENV.md](ENV.md)                           | Complete environment variable reference |
| [ARCHITECTURE.md](ARCHITECTURE.md)         | System design and service decomposition |
| [TESTING_STRATEGY.md](TESTING_STRATEGY.md) | Testing pyramid and quality gates       |
| [SECURITY.md](SECURITY.md)                 | Security architecture and compliance    |
| [DECISIONS.md](DECISIONS.md)               | Architectural decision records index    |
| [API.md](API.md)                           | API endpoint reference and error codes  |
| [RUNBOOK.md](RUNBOOK.md)                   | Production incident response            |
