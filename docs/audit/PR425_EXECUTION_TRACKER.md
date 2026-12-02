# PR #425 execution tracker — Docker/CI integration remediation

**Status:** Partial — infrastructure fixes verified locally at `a9e439a1` (session 2); container CVE rescan and the GitHub gates at the new head are not run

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

## Session 2 — P0 dependency and container remediation (base `a9e439a1`)

### Task 1 — GHSA-37g9-w4hg-h9qr (`ws`)

- Chain confirmed from the lockfile: `react-native@0.88.1 → ws@7.5.13`; a patched
  `ws@7.5.14` was already in the graph. `ws@8.x` is a separate gateway dependency
  and was not touched.
- Fix: one scoped override, `pnpm.overrides["react-native>ws"] = "^7.5.14"`.
  Lockfile now resolves a single `ws@7.5.14`; no `ws@7.5.13` entry remains.
- `pnpm install --frozen-lockfile`: exit 0.
- `pnpm audit --prod`: exit 0, **0 high / 0 critical**, 1 low + 4 moderate
  (minimatch, glob, terser, node-forge — unrelated to this advisory).
- `@faltu/buyer-mobile` typecheck (`build`): exit 0.
- Buyer-mobile tests are **red at the base SHA too**: Mobile CI run 46764091157
  (commit `a9e439a1`) fails the same `checkout-already-placed`, `checkout-youpi`,
  `account` i18n, `retryingFetch`, `SecureAuthProvider` and
  `ServiceSwitcher.accessibility` cases. Local run: 12 failed / 850 passed
  (unit) and 5 failed / 233 passed (tsx). The subset in `session-retry`,
  `retryingFetch` and `eta` is PR #408's auth/retry work; none of these files
  import `ws`.
- Native Android: Mobile CI at `a9e439a1` fails `:app:mergeDebugNativeLibs`
  because the runner ran out of disk (`No space left on device`), not on a code
  or dependency error. A local `assembleDebug` was started and killed by an
  environment restart; it is **not** claimed as passing.

### Task 2 — production-only container runtime

Both Dockerfiles copied the whole builder workspace (devDependencies, five
mobile apps, Gradle wrappers, esbuild/tsx, TypeScript) into the runtime stage
and started the app through `tsx`.

- Runtime is now a `pnpm deploy --prod --legacy` closure: compiled workspace
  `dist`, Prisma client (generated into `packages/db/src/generated/prisma` and
  compiled), `sharp`/`@img/sharp-linux-x64`, the buyer-app workspace dependency
  and the OpenAPI documents only.
- `node dist/server.js` alone cannot resolve `@faltu/modules/<name>`: pnpm
  creates `node_modules/@faltu/modules` as a symlink directory with no manifest,
  so Node treats it as a directory import (`ERR_UNSUPPORTED_DIR_IMPORT`,
  reproduced locally). The runtime stage writes a wildcard `exports` manifest
  for that directory, so the compiled entrypoint works without tsx.
- TypeScript is an optional peer of `@prisma/client`; it is removed from the
  runtime closure explicitly. esbuild/tsx never enter it.
- Verification against the deploy closure (no tsx/esbuild/typescript):
  - health `{"status":"ok","checks":{"database":"ok","redis":"ok"}}`;
  - `GET /openapi.json` and `/openapi.yaml`: 200;
  - `pnpm demo:cod`: exit 0 (out-of-zone refusal, full COD lifecycle, keyed
    replay, inventory consumption, 10 canonical events);
  - `pnpm ws:smoke` against the gateway closure: exit 0 (authenticated
    subscription acknowledged, correlated `order.status` received).
- Before sizes (local compose images): monolith 1.34 GB, gateway 1.34 GB.
- Verified rebuild before the final prune relocation: monolith 916 MB
  (`sha256:20e5973abe98`), gateway 190 MB (`sha256:48483a2702fa`). The monolith
  image ran the full COD smoke (exit 0); the gateway image ran the WebSocket
  smoke (exit 0); both ran as uid 1000 with no tsx/esbuild/typescript.
- The Prisma CLI/migrate/studio stack, its `effect`/`pglite` deps, the
  TypeScript 7 native compiler and npm are pruned inside the deploy output, so
  the runtime COPY layer does not contain them. Final rebuilt images:

  | Image | Size | Image ID | Smoke |
  | --- | --- | --- | --- |
  | monolith (before) | 1.34 GB | `sha256:6045800ba54b…` | — |
  | monolith (after) | 648 MB | `sha256:f3395afdd516…` | health ok, OpenAPI 200, COD exit 0 |
  | ws-gateway (before) | 1.34 GB | `sha256:7ac3d0f620fc…` | — |
  | ws-gateway (after) | 588 MB | `sha256:80c0f7f10d45…` | health ok, WS smoke exit 0 |

  Both run as uid 1000; `prisma`, `@prisma/studio-core`,
  `@typescript/typescript-linux-x64`, `typescript` and npm are absent from the
  runtime filesystems. Docker layers are additive, so the prune had to move
  into the builder's `/out`; pruning in a later layer left the image size
  unchanged.
- Image-level smokes ran against a disposable Postgres 17 + Redis on an
  isolated Docker network, with the guarded demo seed.

### Task 3 — Trivy disk exhaustion

The failure is exact: Trivy downloaded `trivy-java-db` to
`~/.cache/trivy/java-db/trivy-java.db` and hit `no space left on device` after
both 1.34 GB images were built. Fix keeps full scanner coverage: the workflow
now reports `df -h /` and `docker system df` before the builds and runs
`docker builder prune -f` after them (images are already built) before any
scan. No `ignore-unfixed`, severity or scanner exclusion was added, and the
Java DB is still downloaded. `docker.yml` now pins `trivy-action` to the same
commit already pinned in `security.yml` instead of the mutable `v0.36.0` tag.

### Environment incident

During the final rebuild, Docker Desktop restarted and reset its state: local
images, containers, networks and volumes (including the disposable Postgres
and Redis used for these smokes) were removed by the daemon. This is an
environment event, not a repository change. The pre-reset image evidence above
is retained; the final rebuild and re-provisioning were re-run from scratch.

### Session 2 verification log

All commands ran in `/home/bali/bali/faltu-project` against the healthy checkout
at `a9e439a1` with `pnpm --dir /home/bali/faltu-clean-20261201`.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | lockfile consistent with the override |
| `pnpm audit --prod` | 0 | 0 high / 0 critical |
| `pnpm --filter @faltu/buyer-mobile build` | 0 | typecheck only |
| `pnpm check:docs` | 0 | 195 pass / 48 warn |
| `pnpm check:monorepo` | 0 | workspace, API, env, docs, migrations, agents all pass |
| `pnpm check:repo-hygiene` | 0 | no tracked build output, screenshots or env files |
| `pnpm lint` | 1 | 2 pre-existing errors in unmodified PR #408 files (`LocationContext.tsx:115`, `favoritesSession.ts:14`); no changed file is linted |
| `pnpm test --coverage` | 1 | 8 failed / 4343 passed, 3 files, all introduced by PR #408 commit `06ce45d2` |
| `pnpm check:app-coverage` | 1 | `coverage/coverage-summary.json` was not produced by the failing run |
| `docker build -f apps/backend/monolith/Dockerfile` | 0 | 648 MB, `sha256:f3395afdd516…` |
| `docker build -f apps/backend/ws-gateway/Dockerfile` | 0 | 588 MB, `sha256:80c0f7f10d45…` |
| `demo-cod-e2e.mjs` vs monolith image | 0 | full COD lifecycle, 10 canonical events |
| `ws-smoke.mjs` vs gateway image | 0 | authenticated subscription + correlated `order.status` |

Image smokes used a disposable Postgres 17 (`faltudb_dist_test`, created by
`prisma db push` + guarded seed) and a throwaway Redis on an isolated Docker
network. No production service, secret or real customer data was used.

### Remaining blockers (release-gated)

1. **Pre-push gate.** The pre-push hook runs `pnpm verify`, which is red on the
   pre-existing `session-retry`, `retryingFetch` and `eta` failures owned by
   PR #408 (`06ce45d2`). `--no-verify` is not used, so these commits stay local
   until that dependency lands or the owner authorizes a different path. The
   failing set is `packages/api-client/src/session-retry.test.ts` (5),
   `apps/buyer-mobile/src/infrastructure/retryingFetch.test.ts` (2) and
   `packages/modules/eta/src/eta.test.ts` (1); none of them imports `ws`, the
   Dockerfiles or the workflows. `git push origin HEAD` was attempted without
   `--no-verify` and was rejected by the hook: `husky - pre-push script failed
   (code 1)`, `error: failed to push some refs`. The remote branch is unchanged;
   all seven commits remain local.
2. **Container CVE rescan — measured.** Trivy 0.77.0 was installed to
   `/tmp/opencode` (outside the repo) and both final images were rescanned at
   `HIGH,CRITICAL`:

   | Image | HIGH | CRITICAL | fixed | unfixed |
   | --- | --- | --- | --- | --- |
   | `faltu-monolith:final2` | 50 | 0 | 0 | 50 |
   | `faltu-ws-gateway:final3` | 50 | 0 | 0 | 50 |

   Every finding is a Debian 13 OS package with no fixed version (util-linux
   `CVE-2026-76642`, `CVE-2026-78408/78409/78410`, libacl1 `CVE-2026-54369`,
   ncurses, perl-base, openssl-provider-legacy). They stay release-blocking
   until a fixed base image exists or the owner approves a risk register; no
   `ignore-unfixed` or severity relaxation was added.
3. **Scan-coverage change the owner must accept.** Trivy reports **0 npm
   findings** for both images because the production closure ships no
   `pnpm-lock.yaml`, and Trivy's Node.js analyzer only enumerates lockfiles.
   The previous images copied the whole workspace, so they did surface npm
   findings — including build-only packages such as esbuild that were never
   needed at runtime. JavaScript coverage is still gated by the
   `production-dependency-audit` job (`pnpm audit --prod --audit-level=high`,
   0 high / 0 critical) and by dependency-review, but the CycloneDX SBOM is now
   OS-only. Restoring a production-only JS SBOM needs a decision, because
   copying the workspace lockfile would also report dev-only packages that the
   image does not contain.
4. **CI SBOM + digest artifact** must still come from the workflow run; the
   local scan proves the counts but is not a CI artifact.
5. Pre-existing and unchanged: dependency-review 403 (private-repo
   eligibility), 12 gitleaks findings in unreachable `.pnpm-store` blobs,
   buyer-mobile Android CI disk failure.
6. Pre-existing and unchanged: `security.yml` scans CRITICAL only with
   `ignore-unfixed: true`. This change neither widened nor added that
   relaxation, but the strict HIGH/CRITICAL gate with a real exit code lives in
   `docker.yml`; the two policies should be reconciled by the owner.

### Rollback

Each change is independently revertible: drop the `react-native>ws` override and
re-run `pnpm install`; restore the previous Dockerfile `COPY`/`CMD` lines; remove
the two `df`/`prune` steps and the action pin. No schema, data, contract or
environment variable changed, so no migration or data rollback is involved.

### Independent QA

`qa-reliability` (read-only) re-checked the change at `00979a43` and reported
**no blocking defect**:

| Item | Verdict |
| --- | --- |
| TypeScript/native-compiler prune and builder-side `/out` prune | PASS |
| Build artifacts (`src`, `Dockerfile`, `docker-setup.sh`, `tsbuildinfo`) removed | PASS |
| Image-level evidence (sizes, IDs, health, OpenAPI, uid, COD, WS) | PASS — both smokes re-run independently, exit 0 |
| `security.yml` not weakened | PASS — only `df`, `docker system df`, `builder prune` added |
| `trivy-action` pin matches between workflows | PASS |

QA also noted, non-blocking: a few dangling symlinks and ~3 MB of leftover
entries (`@prisma/dev`, `@electric-sql+pglite-tools`, `valibot`) remain in the
image; one `P2028` refund-outbox log line appeared in 20 minutes of container
logs but the same error exists in pre-image host logs and the database was
healthy; and the images were built from the working tree minutes before the
commits, so no CI artifact ties the digests to a commit.

## Session 3 — CI COD determinism, runtime SBOM, auth unblock

### Task 2 — CI COD smoke determinism (root cause verified)

`packages/db/prisma/seed.ts` writes the 24-hour demo-city overlay only inside
`if (process.env['REDIS_URL'])`. The CI seed step exported `DATABASE_URL` and
`ALLOW_DEMO_SEED` but not `REDIS_URL`, so `faltu:city:gurgaon` was never
written and `DEFAULT_CITIES.gurgaon` (07:00–23:30 Asia/Kolkata) applied. The COD
smoke's in-zone order then hit `cityHoursOpen=false` → `openNow=false` → 409
`STORE_CLOSED`. Reproduced at 06:26 IST, outside the default window.

Fix is confined to the CI fixture: the seed step now exports
`REDIS_URL: redis://localhost:6379`, and the smoke asserts the 24-hour overlay
before ordering so a missing fixture reports its cause instead of a 409. No
serviceability rule, city default or operating hour was changed.

| Check (disposable DB `faltudb_ci_seedtest`, Redis `:6381`) | Result |
| --- | --- |
| seed without `REDIS_URL` | exit 0, overlay absent — silent skip confirmed |
| smoke with overlay absent | exit 1, `faltu:city:gurgaon 24h overlay missing — seed with REDIS_URL exported` |
| serviceability at 06:30 IST, default `07:00–23:30` | `openNow=false`, `serviceable=false` — the 409 condition |
| serviceability at 06:30 IST, overnight `20:00–07:00` | `openNow=true`, `serviceable=true` |
| serviceability, `00:00–00:00` | `openNow=true`, `serviceable=true` |
| seed with `REDIS_URL` | exit 0, overlay `{"openLocal":"00:00","closeLocal":"00:00"}`, TTL 7,776,000 s |
| COD smoke, CI config (`RATE_LIMIT_MAX=100000`) | exit 0 — overlay ok, out-of-zone refused, full lifecycle, 10 events |

Note: a repeated local smoke inside one minute hit the 30 req/min
`ordersPostLimiter` because the container ran with `RATE_LIMIT_MAX=1000`; CI
sets `100000`, which puts the per-endpoint limiters in test scale.

### Task 3 — runtime JavaScript SBOM (implemented and verified)

`scripts/image-runtime-inventory.cjs` runs **inside** the image and reads the
installed `node_modules` (top level, pnpm content store, and nested workspace
namespaces such as `@faltu/modules/<name>`), the dpkg database and
`/etc/os-release`. `scripts/image-runtime-sbom.mjs` merges that into CycloneDX
1.5 and validates it before writing.

Measured against the current images (`source.sha 3fa9bf87`):

| Image | npm | direct | deb | native | image id |
| --- | --- | --- | --- | --- | --- |
| `faltu-monolith:final2` | 292 | 36 | 80 | `@img/sharp-linux-x64@0.35.5`, `@img/sharp-libvips-linux-x64@1.3.4` | `sha256:f3395afd…6611c` |
| `faltu-ws-gateway:final3` | 184 | 4 | 80 | none | `sha256:80c0f7f1…7da6` |

Provenance is explicit: both images are locally built, so the SBOM records
`faltu:image.digest.source = unavailable-local-id-only` and **no**
`faltu:image.digest`. The containerd store reports `name@sha256:<config digest>`
for local builds, which equals the image ID; the script refuses to present that
as a registry manifest digest. A pushed image gets the real digest.

Validation performed:
- CycloneDX 1.5 structure, unique `bom-ref`s, `pkg:npm`/`pkg:deb` purls, root
  `dependencies` entry with 36 direct npm refs, and declared-vs-actual npm count
  all asserted before the file is written.
- Trivy 0.77 `sbom` scan reads the file as a `Node.js` / `node-pkg` target with
  **292 packages** and a `debian 13` target with 80 packages, so JavaScript
  components reach vulnerability analysis.

Fail-closed behaviour, each executed:

| Case | Exit |
| --- | --- |
| expected package absent (`definitely-not-installed`) | 1 |
| malformed `package.json` inside the image | 1 |
| no JavaScript packages found | 1 |
| image cannot be inspected | 2 |

Negative control (isolated, never committed, never in a production image):
a throwaway `node:26-slim` image with `lodash@4.17.20` and `minimist@1.2.0`.
Its SBOM produced a `node-pkg` target with 6 findings including
`CVE-2021-23337` (HIGH) and `CVE-2021-44906` (CRITICAL), proving the SBOM path
actually detects JavaScript vulnerabilities.

Known limit: the same control with `ws@7.5.13` returned **0** findings — Trivy's
database does not carry GHSA-37g9-w4hg-h9qr for npm. That is why the
repository-wide `pnpm audit --prod --audit-level=high` job is retained; Trivy
is not a substitute for it.

CI: `security.yml` now generates both SBOMs from the built images with
`--expect` lists and scans each SBOM independently (CRITICAL, `ignore-unfixed`
mirroring the existing image-scan policy). Missing packages, malformed
manifests or an empty inventory fail the job before the scan. Direct
`trivy image` scanning and the Java DB are unchanged.
