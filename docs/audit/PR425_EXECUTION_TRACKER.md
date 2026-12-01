# PR #425 execution tracker — Docker/CI integration remediation

**Status:** Partial — infrastructure fixes verified locally at `c3f69d51`; GitHub checks at the new head not yet re-run

Sanitized, append-only record for the PR #425 engineering session. Statuses:
**VERIFIED** (executed evidence at the SHA below), **PARTIAL**, **BLOCKED**, **NOT RUN**.
No secret values, credentials or customer data are recorded here.

## Session base

| Field | Value |
| --- | --- |
| PR | #425 `infra(docker): integrate Docker with GitHub Actions and GHCR` |
| Branch | `infra/docker-github-integration-master` |
| Base SHA at session start | `c3f69d519bdda2ade1b8cea3a46316379d9c57a5` |
| Healthy checkout | separate clone; original checkout is corrupt (one `.pnpm-store` blob at abandoned `f76837e0a`, unreachable from HEAD/master) |
| Out of scope | auth/retry/ETA session fencing — owned by PR #408, not duplicated here |

## Tasks

| # | Task | Owner | P | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| A | Repository integrity + sync | lead | P0 | VERIFIED | `git fsck --strict` clean; ff to `c3f69d51`; two doc commits; tree hash identical after recovery |
| B | COD lifecycle smoke | lead | P0 | VERIFIED | `pnpm demo:cod` exit 0; 1 out-of-zone refusal, 10 canonical events |
| C | Integration shutdown | lead | P0 | VERIFIED | nested-pnpm removed; `ERR_PNPM`/SIGTERM lines: 0; DB dropped |
| D | Commit + delivery | lead | P0 | PARTIAL | committed/pushed; GitHub checks pending |
| E | Trivy disk + SBOM | devops | P0 | NOT RUN | — |
| F | Container CVE remediation | security | P0 | BLOCKED | 50 Debian HIGH with no fixed version; risk register requires owner approval |
| G | Historical credential scan | security | P0 | BLOCKED | 12 findings in `.pnpm-store` blobs of unreachable commit; branch deletion needs approval |
| H | Dependency review 403 | devops | P0 | BLOCKED | private-repo feature/plan eligibility, needs account-level decision |
| I | Buyer-mobile CI logs | qa | P0 | NOT RUN | — |

## Task B evidence — COD smoke

Guarded disposable environment only: database `faltudb_cod_test`
(`CREATE DATABASE` + `prisma db push` + `db seed` with `ALLOW_DEMO_SEED=yes`),
throwaway Redis container on `127.0.0.1:6381`, monolith on `:3201`.

- In-zone order (`28.461,77.028`) accepted; status `STORE_ACCEPTED`.
- Out-of-zone order (`28.5,77.1`) → `409 NOT_SERVICEABLE`.
- Auto-accept → pick → pack → assign → handover → OTP delivery.
- COD collect `7400`, keyed replay identical, same key with different amount → `409`.
- Inventory `41 → 40`; canonical events 10; 8 buyer notifications for the order.

Fixture repair (`packages/db/prisma/seed.ts`): the demo outlet carried
`citySlug` with `lat/lng` NULL, and `config/service.ts` fails closed for a
city-scoped outlet without coordinates — so every geocoded order was refused.
The seed now writes the Sector 29 anchor (`28.4595,77.0266`, radius 3 km) in
both `create` and `update`, plus a `faltu:city:gurgaon` overlay with the
documented 24h `00:00-00:00` schedule so lifecycle smokes do not depend on the
clock. Real cities keep their configured hours.

Regression coverage: `packages/modules/config/src/config.test.ts` — fails
closed without coordinates, accepts in-radius, refuses out-of-radius
(84 tests pass).

Prepaid is **not** covered: `YOUPI_SANDBOX_ENABLED=0` and `ONLINE_PAYMENT_UNAVAILABLE`
is correct while prepaid checkout is disabled. A YouPI sandbox test remains a
separate required verification.

## Task C evidence — integration harness

`scripts/setup-integration.ts` spawned `pnpm --filter @faltu/monolith dev`,
so pnpm printed `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` for the harness's own
SIGTERM teardown, and `tsx watch` added a supervisor the harness could not own.
It now spawns `node <tsx cli> src/server.ts` in the monolith directory, marks
intentional shutdown, and fails the run if the monolith exits on its own.

- Single-file retry after a cold-I/O timeout: exit 0, 11/11, no pnpm noise, DB dropped.
- A failing test produced exit 1 (235/236 in the full run); a setup-guard
  violation also produced exit 1.
- Observed flake: `lifecycle.integration.test.ts` hit a Prisma 5000 ms
  interactive-transaction timeout once on cold I/O and passed on retry.

## Next executable actions

1. Re-run required checks on the pushed head; record results here.
2. Trivy: measure runner disk, then decide scanner cache policy (devops).
3. CVE risk register for unfixable Debian HIGH findings; owner approval.
4. Gitleaks fingerprints for dependency-store blobs; branch deletion needs approval.
5. Dependency-review eligibility decision.
6. Buyer-mobile log retrieval.

## Rollback

Revert the two commits below; the change is additive (one new script, one doc)
plus fixture/test/harness edits. No schema, migration or API contract changes.

## Task C2 evidence — WebSocket smoke

Previously `skipped` because the prepaid demo e2e failed first. With the COD
smoke in place it runs again and exposed a real bug: `scripts/ws-smoke.mjs`
chained `.catch(...)` outside the Promise executor, where `timer` and `reject`
are not in scope, so every run ended in `ReferenceError: timer is not defined`
after a successful connect and publish. The catch is removed; the executor
already rejects. CI run 46674054254 step 18 (COD smoke) passed; step 19
(WebSocket smoke) failed for this reason.
