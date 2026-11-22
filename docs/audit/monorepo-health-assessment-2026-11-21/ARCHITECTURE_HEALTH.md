# Architecture Health

## Strengths

- Modular monolith is preserved: 24 module packages under `packages/modules`.
- No direct sibling module imports were found inside `packages/modules`.
- Cross-domain behavior is composed in `apps/backend/monolith/src/server.ts`.
- Prisma is the durable truth; Redis is used for ephemeral/cache/coordination concerns.
- Shared packages (`types`, `utils`, `api-client`, `analytics`, `ai-gateway`) provide common foundations.
- Architecture, ADRs, module docs, and ownership rules are extensive.

## Coupling and composition root

- `apps/backend/monolith/src/server.ts` is 3,579 lines.
- It imports 22 module namespaces and wires auth, routing, orchestration, reactions, and operational sweeps.
- This is the highest structural maintainability risk in the repository.
- The file is intentionally exempted from ESLint in `eslint.config.js`, which reduces static quality coverage for the most important integration file.

## Package boundaries

- Module packages do not import sibling modules directly.
- Applications import modules directly in 20+ locations. This is acceptable for composition but increases coupling to package APIs.
- `buyer-app` and `delivery-app` are domain shells rather than UI apps.
- `rider-onboarding` and `web-tokens` are not imported by the monolith; their runtime role should be documented as frontend/token-only or scaffold.

## Circular dependencies

- No circular-dependency tool was run in this audit.
- TypeScript project build (`pnpm build`) succeeded, which provides indirect evidence that the declared build graph is currently valid.
- Recommend running `madge` or equivalent in CI before major refactoring.

## Type safety

- Root TypeScript config is strict with `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, and `erasableSyntaxOnly`.
- Root typecheck passed.
- All app builds passed.
- Lint found 240 `no-explicit-any` warnings and 34 unused-variable warnings.
- Some generated `.js`/`.d.ts` files exist beside source in packages and are gitignored; they can obscure review.

## Reusability

- Shared design tokens and components are used across web apps.
- Mobile apps share RN theme tokens.
- `@faltu/utils` provides auth, error, geo, logger, and window helpers.
- `@faltu/api-client` provides fetch client.
- Duplication risk exists in thin web consoles that repeat boilerplate.

## Cross-application consistency

- Web apps use Vite and shared tokens; mobile apps use Expo.
- Operational app depth varies significantly.
- Documentation distinguishes restaurant and dark-store modes, but implementation depth varies.
- Some web consoles are 4-6 files and rely on backend routes that may be partial.

## Architecture score: 78/100

Rationale: strong module boundaries and documentation, but the 3,579-line composition root, uneven app maturity, and prototype/live mixing reduce the score.<|end|><|start|>write to=assistant<|channel|>analysis<|message|>Created file successfully: docs/audit/monorepo-health-assessment-2026-11-21/ARCHITECTURE_HEALTH.md