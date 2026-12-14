# Contributing to Faltu

**Last Updated:** 2026-11-21
**Status: Partial**

> Rules for code and docs. Prefer linked live contracts when describing runtime behavior.
> Repository gate: `pnpm verify` (see the root `package.json` for the exact command chain). The separate CI workflow also runs PostgreSQL/Redis integration tests and Docker builds; the Expo Android matrix is conditional on the SDK58 upgrade branch pattern. A workflow definition is not a passing result.

---

## Overview

Faltu is a Bihar-first delivery product for restaurant food delivery and grocery / quick commerce. The backend is a modular monolith with a separate WebSocket gateway; the repository also contains web, mobile and TypeScript domain-shell workspaces. Check [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) before describing a workspace or package as complete or production-ready.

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

1. **Always gate before push** — run `pnpm verify` on the exact revision and retain its output; also check applicable CI jobs (integration and Docker are separate workflow jobs).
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

Gate: `pnpm verify`. Its exact steps are defined by the root `package.json`; inspect that script before relying on this guide after toolchain or CI changes.

---

## Development Workflow

```mermaid
flowchart LR
    A[Create Branch] --> B[Implement]
    B --> C[Test Locally<br/>pnpm test]
    C --> D[Gate<br/>pnpm verify]
    D --> E{Pass?}
    E -->|Yes| F[Push & PR]
    E -->|No| B
    G --> H{Pass?}
    H -->|Yes| I[Review<br/>≥1 approval]
    H -->|No| F
    I --> J[Resolve Comments]
    J --> K[Merge to master]
    K --> L[Deploy]
```

### Blast Radius Awareness

```mermaid
graph TB
    subgraph High_Cost["High Blast Radius — Gate Required"]
        T[packages/types] --> S[All services + apps]
        D[packages/db / Prisma] --> S
        UI[shared UI / client packages] --> A[All consuming apps]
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
| Existing app workspaces | 7 web, 5 mobile and 2 TypeScript domain shells | Presence in the workspace does not prove screen, build, role or production readiness; check implementation status and app-specific tests |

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
| **lint-staged**     | Pre-commit hook currently applies ESLint to `*.ts` files | `.husky/pre-commit` |
| **TypeScript**      | Type safety, no implicit `any`                      | `pnpm typecheck` |
| **Repository gate** | Build, typecheck, coverage, lint and integrity checks | `pnpm verify` |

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

### Git hooks (Husky + lint-staged)

The checked-in hooks currently do the following:

- `.husky/pre-commit` runs `pnpm lint-staged`.
- The root `lint-staged` configuration applies `eslint --fix` to `*.ts` files only; it does not run Prettier on Markdown, JSON, JavaScript or TSX.
- `.husky/pre-push` runs `pnpm verify`.

`pnpm install` invokes the root `prepare` script (`husky`). No Markdown formatter is wired into the checked-in pre-commit hook.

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

The current root script runs: build shared packages → typecheck → unit tests with coverage → buyer-mobile TSX tests → app coverage → lint → full workspace build → workspace, API-contract, hook-order, migration-chain and documentation checks. PostgreSQL/Redis integration and Docker build jobs are separate CI jobs.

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


## Remote and multi-agent development

The registered remote coordinator (`chatgpt-remote`) works through GitHub under the owner's authorized connection; its authority boundary, concurrency rule and handoff contract are in [`standards/AI_AGENT_OPERATIONS.md`](standards/AI_AGENT_OPERATIONS.md#remote-engineering-agents). That access is the owner's responsibility and is not verified by this repository.

Inspect remote state without modifying a working branch. Stop on a failed fetch; do not treat stale remote refs as current evidence.

```bash
git fetch origin --prune && git status --short --branch && git rev-parse HEAD origin/master && git worktree list
```

Create an independent worktree for each independent writer using an unused path and branch name:

```bash
git worktree add --no-track -b fix/remote-task ../faltu-remote-task origin/master
```

Preserve dirty and untracked work; do not automatically stash, reset or clean. Worktrees isolate files, not database names, Redis, Compose services or host ports. Use disposable isolated services or serialize runtime work.

On a clean branch, use `git merge --ff-only origin/master` when it can advance without divergence. Rebase only an exclusively owned, unpublished branch. For a published/shared divergent branch, coordinate an ordinary merge from the target branch or publish a fresh replacement branch and PR if policy requires linear history. Never force-push. Resolve conflicts with the owning specialist or abort the active merge/rebase; preserve unrelated work.

Serialize overlapping writes as required by [AGENTS.md](../AGENTS.md). Run the required checks before explicitly pushing the feature branch (for example `git push -u origin fix/remote-task`). Record base and head SHA, actual tested revision (including PR event merge SHA where applicable), ownership, commands and exits. Re-fetch and reverify after a revision changes.

## Merge Requirements

All must be satisfied before merging:

1. `pnpm verify` passes on the exact PR head in an executable CI run. Vitest's current global coverage thresholds are 40% lines, 38% statements, 31% functions and 29% branches; integration and Docker jobs must also pass where applicable.
2. At least **1 approval** (2 for financial-path, infrastructure, or Prisma changes)
3. All review comments resolved
4. No new SonarQube blocker or critical issues
5. PR targets `master` and is up-to-date with the current target branch before merge.

> **Branch update:** Follow [remote and multi-agent development](#remote-and-multi-agent-development); do not rewrite published branch history.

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

### New deployable backend process

Faltu's current HTTP composition is the modular monolith; there is no separate API-gateway workspace in the current backend topology. Do not split a domain into a new process as a routine cleanup.

Before proposing a new deployable process:

1. Write an ADR describing the operational need, data ownership, failure boundaries, security, observability, deployment and rollback plan.
2. Measure the bottleneck or organizational constraint that a process boundary is intended to solve.
3. Define its contract with the monolith and other consumers; avoid cross-service database access.
4. Add a workspace, Docker/deployment configuration, environment contract, health checks and runbook only after the architecture decision is approved.
5. Update the implementation inventory and test the integrated deployment path.

New HTTP routes remain mounted through `apps/backend/monolith/src/server.ts` unless an approved architecture change explicitly moves the boundary.

### New Type

1. Define in `packages/types/src/`
2. Export from package index
3. Run `pnpm typecheck` to verify downstream consumers compile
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
| **Unit** | Vitest (`pnpm test`) | Business logic, validators and pure functions | Root Vitest config enforces global coverage thresholds |
| **Integration** | Vitest integration config (`pnpm test:integration`) | PostgreSQL/Redis-backed routes, repositories and concurrency behavior | Use a separate disposable `TEST_DATABASE_URL`; never share development or production data |
| **Mobile** | Workspace test/build scripts plus physical-device checks | Buyer and role-specific app journeys | A web preview or Metro startup is not device acceptance |
| **End-to-end demo** | `pnpm demo:e2e` | Local API lifecycle smoke | Current master script must run only against a disposable local database |
| **Load / resilience** | See [LOAD_TESTING.md](./LOAD_TESTING.md) and [FAILURE_MODES.md](./FAILURE_MODES.md) | Hot paths and failure behavior | Define a measurable scenario and retain execution evidence |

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

Run `pnpm check:docs`, `pnpm check:api-contract` and `pnpm check:env-docs` as appropriate. No Markdown regeneration script is declared in the root package scripts at this revision; update maintained Markdown directly and regenerate machine-readable contracts using their documented tools.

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
pre-existing (not caused by your change), file a separate bug and update the branch using the documented remote collaboration workflow once it is fixed.

**Q: Can I use `// @ts-ignore` for a quick workaround?**

No. Zero exceptions. If you need to bypass TypeScript, it means your types are wrong — fix the types.

**Q: My branch is behind `master`. Do I merge or rebase?**

Follow [remote and multi-agent development](#remote-and-multi-agent-development). Fetch and inspect first; fast-forward when possible, and coordinate a divergent published branch without rewriting its history.

**Q: How do I test a change that affects multiple services?**

Start the monolith and WebSocket gateway with `pnpm eco dev`. Add focused module tests and, where persistence or concurrency is involved, PostgreSQL/Redis integration tests. Keep OpenAPI, the route matrix and API reference synchronized for HTTP contract changes.

**Q: Who reviews financial-path PRs?**

The payments team lead + one additional reviewer. The PR description must include idempotency analysis and testing
evidence for retry/duplicate scenarios.

**Q: What if I need to add a new environment variable?**

Add it to `.env.example` with a safe placeholder and document it in `docs/ENV.md`. Then run `pnpm check:env-docs`; never commit a real secret.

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
