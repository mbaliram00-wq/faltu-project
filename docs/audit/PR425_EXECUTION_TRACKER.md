# PR #425 execution tracker — Docker/CI integration remediation

**Status:** Partial — local gates green at `81d9571fb` (including the same-session 401 retry fix and its negative tests); exact-head GitHub checks are blocked before runner allocation by account billing (0 executed steps).

Cross-PR disposition: [`OPEN_PR_REVIEW_TRACKER.md`](OPEN_PR_REVIEW_TRACKER.md).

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
`--expect` lists and scans each SBOM independently (CRITICAL). Missing
packages, malformed manifests or an empty inventory fail the job before the
scan. Direct `trivy image` scanning and the Java DB are unchanged. The
`ignore-unfixed: true` option was removed from all four CRITICAL gates so an
unfixed critical finding fails closed instead of being silently ignored.

### Phase 1 verification — npm components reach vulnerability analysis

- `trivy sbom` reads the monolith SBOM as two targets: `Node.js`
  (`node-pkg`, **292 packages**, 0 findings) and `debian 13` (80 packages, 21
  findings). The gateway SBOM reports `node-pkg` with **184 packages**.
- Negative control (throwaway image, never committed, never a production
  image): `lodash@4.17.20` + `minimist@1.2.0` produced 6 JavaScript findings
  including `CVE-2021-23337` (HIGH) and `CVE-2021-44906` (CRITICAL).
- Control with `ws@7.5.13` produced **0** findings because Trivy's database
  does not carry GHSA-37g9-w4hg-h9qr for npm. Trivy is not a substitute for
  `pnpm audit --prod --audit-level=high`, which is retained.
- Provenance: both images are locally built, so the SBOM sets
  `faltu:image.digest.source = unavailable-local-id-only` and omits
  `faltu:image.digest`. The containerd store reports `name@sha256:<config
  digest>` equal to the image ID; that is never labelled a manifest digest.
- Dependency graph: the root container component `dependsOn` the 36 direct npm
  refs (monolith) and 4 (gateway); every dependency target resolves to a
  declared component.
- Fail-closed exits re-executed: missing expected package 1, malformed
  `package.json` 1, empty inventory 1, image not inspectable 2.

## Phase 2/3 — authentication reconciliation

PR #408 (`fix/361-session-isolation`, head `93a030ef`) and #409
(`integration/lead-exec-20261129`, head `dee95fae`) overlap on nine files with
divergent implementations. #409's buyer identity stays as-is: no JWT decoding
is used as identity authority for opaque credentials. The explicit session
generation is provider-owned instead.

Implemented:

- `packages/api-client`: a 401 retry must still belong to the active session.
  The failing credential is compared with the active one, anonymous mutations
  are never replayed, and refresh is single-flighted per logical session
  generation (`getSessionGeneration`) so an async rotation is not mistaken for
  an account switch.
- `apps/buyer-mobile` logout queue: one storage lock serializes every
  read/modify/write; the snapshot is taken under the lock; network runs
  outside it; reconciliation re-reads and removes only exact completed
  records; concurrent flushes coalesce; storage and network failures keep the
  records; retention is bounded at 5 with an observable
  `logout_revocation_evicted` event.
- A 401 no longer counts as revocation proof. `expressAuth` rejects a retired
  bearer before `/auth/logout` runs, so the handler may never have revoked the
  family. Only an explicit 2xx completes a record; the 24-hour record expiry is
  the bound.
- Provider session generation: sign-in, account switch and logout bump it
  synchronously; restore and refresh publish only if their generation is still
  current; the refresh credential pair is snapshotted before logout awaits
  device storage; concurrent initial sign-ins resolve to the last one.

Deterministic regression tests (deferred storage/HTTP barriers, synthetic
credentials, no network): concurrent enqueue, enqueue during flush,
single-flight flush, storage read failure, network failure, storage write
failure, expiry, bounded retention with eviction, 401 retention, concurrent
initial sign-ins, restore-after-sign-in, logout credential snapshot, and
generation publication to the API client.

Results:

| Gate | Result |
| --- | --- |
| `pnpm --filter @faltu/buyer-mobile test:tsx` | 24 files, 250 tests pass |
| `pnpm test` | 433 files, 4351 pass, 1 expected fail, 1 skipped |
| `pnpm lint` | 0 errors (293 warnings) |
| `pnpm --filter @faltu/buyer-mobile exec tsc --noEmit` | 0 |
| `pnpm verify` | **0** (build, typecheck, coverage, buyer tests, app coverage, hygiene, lint, build, workspace, env, API contract, hook order, migrations, docs, agents) |
| `node scripts/sync-test-catalog.mjs` | regenerated |

## Phase 4 — remaining security blockers

### Debian HIGH findings

The monolith image reports **50 HIGH / 0 CRITICAL**, all Debian trixie OS
packages, none with a fixed version in Trivy's database. 19 packages, 13
unique CVEs:

| Package | Installed | Fixed | CVEs |
| --- | --- | --- | --- |
| util-linux suite (`bsdutils`, `libblkid1`, `liblastlog2-2`, `libmount1`, `libsmartcols1`, `libuuid1`, `login`, `mount`, `util-linux`) | 2.41.5-0+deb13u1 | none | CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 |
| `libsqlite3-0` | 3.46.1-7+deb13u2 | none | CVE-2026-119373, CVE-2026-119374, CVE-2026-119379 |
| `libssl3t64`, `openssl-provider-legacy` | 3.5.9-1~deb13u1 | none | CVE-2026-107494, CVE-2026-124709 |
| `libsystemd0`, `libudev1` | 257.13-1~deb13u1 | none | CVE-2026-16742 |
| `libacl1` | 2.3.2-2+b1 | none | CVE-2026-54369 |
| `libtinfo6`, `ncurses-base`, `ncurses-bin` | 6.5+20250216-2 | none | CVE-2025-69720 |
| `perl-base` | 5.40.1-6+deb13u1 | none | CVE-2026-9538 |

Base-image evaluation:

| Base | HIGH | CRITICAL | Fixed available | Unfixed |
| --- | --- | --- | --- | --- |
| `node:26-slim` (pulled 2026-12-01) | 51 | 0 | 1 (`libzstd1`) | 50 |
| `node:26-bookworm-slim` | 38 | 1 | 6 | 33 |

The built image already ships the fixed `libzstd1` (`1.5.7+dfsg-1+deb13u1`),
so refreshing the base changes nothing. Bookworm trades 12 HIGH for a
CRITICAL and an older base; not adopted.

Package-removal evaluation (reverse dependencies inside the image):
`util-linux`, `bsdutils`, `perl-base`, `ncurses-base` and `ncurses-bin` are
Debian `Essential: yes`; `login`, `mount` and `passwd` (which pulls
`libacl1`) are `Priority: required`. `libsqlite3-0` is required by
`liblastlog2-2`, itself part of util-linux. `libssl3t64` and
`libsystemd0`/`libudev1` are required by `apt`/`libapt-pkg7.0`; Node does not
link system OpenSSL (`ldd node` shows no `libssl`/`libcrypto`). Purging apt and
its library chain would remove 4 unique CVEs but makes the image unpatchable
with apt and is not adopted without owner approval.

Runtime exposure, stated as risk rather than an exception: the process runs as
uid 1000, Node bundles its own OpenSSL 3.5.9, Prisma uses its own engine, and
the vulnerable utilities are not invoked by the request path. A local shell is
still available (`/bin/sh`, `/usr/bin/bash`), so local-privilege-escalation
classes remain reachable by anyone who already has code execution in the
container.

Risk register: **drafted, not approved**. No `trivy` ignore file, no severity
relaxation and no `ignore-unfixed` option was added. The strict
`docker.yml` HIGH/CRITICAL gate remains red until a fixed base exists or the
owner accepts the register.

### Gitleaks 14 vs 12

Reconciled exactly. The local clone had 5597 commits and 3 refs; after
`git fetch` of all remote branches (6969 commits) the same
`gitleaks:v8.30.1 detect` run reports **14**, matching the CI run at
`a9e439a1` (6956 commits, 14). The two extra findings are
`packages/modules/supplier/src/routes.receipt-idempotency.test.ts:116` on
commits `aec6253c` and `4b419934`, which are not ancestors of the PR branch.
All 14 are synthetic test fixtures or README examples (`generic-api-key` on
idempotency keys, one `curl-auth-header` placeholder in `README.md`); no live
credential was found and none was suppressed.

### dependency-review

`actions/dependency-review-action` fails with
`403 Forbidden` on
`GET /repos/{owner}/{repo}/dependency-graph/compare/{basehead}`. The private
repository has no GitHub Advanced Security / dependency-review entitlement, so
the action cannot run; this is an eligibility blocker, not a code defect.

Proposed fail-closed alternative (needs owner approval before implementation):
replace the job with a PR lockfile-diff audit that runs
`pnpm audit --prod --json` at the head revision, fails on any high/critical
advisory, fails closed when the audit endpoint is unavailable, and compares
advisory identifiers against the base revision so a new advisory introduced by
the PR is distinguishable from a pre-existing one. The existing
`production-dependency-audit` job already gates the whole tree and is
retained.

## Phase 5 — final verification at the PR revision

### Gates

| Gate | Command | Result |
| --- | --- | --- |
| Full repository gate | `pnpm verify` | **0** — 434 test files, 4353 pass, 1 expected fail, 1 skipped |
| Buyer-mobile TSX suite | `pnpm --filter @faltu/buyer-mobile test:tsx` | 24 files, 254 pass |
| Provider lifecycle | `vitest run src/state/SecureAuthProvider.test.tsx` | 35 pass |
| Shared client | `vitest run packages/api-client/src` | 52 pass |
| Transport | `vitest run src/infrastructure/retryingFetch.test.ts` | 9 pass |
| Typecheck (root) | `tsc --noEmit` | 0 |
| Typecheck (app) | `@faltu/buyer-mobile exec tsc --noEmit` | 0 |
| Lint | `pnpm lint` | 0 errors, 293 warnings |
| Production audit | `pnpm audit --prod --audit-level=high` | 0 (1 low, 4 moderate — below the gate) |
| Docs | `bash docs/scripts/check-docs.sh` | PASS=195 FAIL=0 |
| Agent policy | `pnpm check:agents` / `check:agent-instructions` | 20 profiles, PASS=179 FAIL=0 |
| Test catalog | `node scripts/sync-test-catalog.mjs` | regenerated (gate fails if stale) |

### Images rebuilt at the PR revision

| Image | Tag | Image ID | Size | npm | deb | native |
| --- | --- | --- | --- | --- | --- | --- |
| Monolith | `faltu-monolith:pr425final` | `sha256:22a2d9f588d4…` | 648 MB | 292 (36 direct) | 80 | 2 (`@img/sharp-linux-x64`, `@img/sharp-libvips-linux-x64`) |
| WebSocket gateway | `faltu-ws-gateway:pr425final` | `sha256:fa0a354f93db…` | 588 MB | 184 (5 direct) | 80 | 0 |

Both built from `5bbd07c4`, the last commit that touches backend or shared
runtime code; `apps/buyer-mobile` and `packages/api-client` are not in either
image's closure (no backend package depends on `@faltu/api-client`). The SBOMs
record `source.sha = 5bbd07c4…`. The only later commit is this documentation
update, which cannot enter the image closure.

These are local builds, so the SBOMs set
`faltu:image.digest.source = unavailable-local-id-only` and claim no manifest
digest; the containerd store's `name@sha256:<config digest>` equals the image
ID and is never reported as a registry digest.

### Runtime verification against the rebuilt monolith

Started on the disposable CI database (`faltudb_ci_seedtest`) with
`NODE_ENV=test`, `RATE_LIMIT_MAX=100000`, the same Redis instance the CI job
uses. `NODE_ENV=production` refuses to boot with local secrets by design
(production requires `rediss://` with a 32-character password and HTTPS
origins), which is why the smoke runs in `test` mode.

| Check | Result |
| --- | --- |
| `GET /health` | 200 |
| `GET /openapi.json` | 200 |
| `GET /openapi.yaml` | 200 (the route is `.yaml`; `.yml` is 404) |
| `pnpm demo:cod` | **0** — 24 h overlay, out-of-zone `NOT_SERVICEABLE`, COD order `27a324a5` for 7400 paisa, dark-store auto-accept, pick/pack, assignment, buyer-OTP delivery, idempotent COD replay, amount-mismatch key reuse rejected, inventory 40 → 39, 10 canonical events, 8 buyer notifications |
| `pnpm ws:smoke` | **0** — health, authenticated handshake, subscription ack, Redis publish with ≈2 receivers, correlated `order.status` |
| Serviceability windows | 100 pass across 3 files (`packages/modules/config`) |

### Scan coverage at the PR revision

| Scan | Result |
| --- | --- |
| `trivy image` monolith | 50 HIGH, 0 CRITICAL, 0 with a fixed version |
| `trivy image` gateway | 50 HIGH, 0 CRITICAL, 0 with a fixed version |
| `trivy sbom` monolith | `node-pkg` 292 packages, 0 findings; Debian 21 findings (4 HIGH) |
| `trivy sbom` gateway | `node-pkg` 184 packages, 0 findings; Debian 21 findings (4 HIGH) |

Known limit, measured rather than assumed: the SBOM OS scan reports **4 HIGH**
where the direct image scan reports **50 HIGH** for the same 80 Debian
packages. The purls do not carry the source-package metadata Trivy needs to
match the Debian security tracker, so the SBOM scan under-reports OS
advisories. Both scans are retained; the SBOM scan is the JavaScript coverage
path, the image scan is the OS authority. Neither replaces
`pnpm audit --prod`.

### Security review disposition

Nine findings from an independent read-only review of the auth diff. Six were
fixed in `20aa13e2`:

| # | Finding | Action |
| --- | --- | --- |
| F1 | Account switch kept the previous buyer's cached orders and search history | Cleared on the switch path, as `endSession` already did |
| F2 | One transient keychain read failure cost a revocation outright | Read retried once; the misleading "retried on the next sign-out" comment removed |
| F3 | A refresh could queue a record pairing the retired access token with the new refresh token | Rotated access credential published in the same critical section as storage |
| F4 | `withRetry` read the method from `init` only, so a `Request`-carried POST was retried as a read | `Request.method` used when `init` omits it; regression test added |
| F5 | An unparseable queue blob blocked push registration indefinitely | Blob cleared with an event; nothing is revocable from it |
| F7 | Generation re-check was skipped between reading the retry token and sending the retry | Generation re-checked immediately before the retry |

Accepted, with rationale:

- **F6** (401 retry replays a mutation without an idempotency key): the retry
  only runs after a successful refresh, and `expressAuth` rejects the request
  before any handler executes, so the first attempt did not commit. Refusing
  the retry would break ordinary recovery from an expired access token.
- **F8** (expired records linger in storage until the next read; the push
  device token is never deleted): the push token is the installation's own
  identifier, not a credential, and pruning happens on the next flush.
- **F9** (miscellaneous): eviction is logged; the anonymous 401 retry costs one
  request and heals a mid-flight token load.

Residual risk carried forward: a queued record whose access credential was
already retired by a rotation cannot authenticate to `/auth/logout`, so it
survives until its 24-hour expiry and keeps `NotificationProvider` from
binding a new push token for that window. This is bounded and fail-closed; the
alternative (treating 401 as success) would declare unrevoked sessions
revoked.

## Phase 6 — CI execution at the PR revision

### Workflow results

First run on `698aa89f` (all four workflows triggered):

| Workflow | Result | Detail |
| --- | --- | --- |
| Security | failure | **Container/SBOM job passed** for the first time; secret scan and dependency review still fail (pre-existing, owner decision) |
| CI | failure → **success on re-run** | `journeys.integration.test.ts` J10 flake; re-run of the same SHA passed |
| Docker | failure | build, integration and compose smoke all pass; Trivy `HIGH,CRITICAL` gate fails on the 50 unfixed Debian advisories already recorded in Phase 4 |
| Mobile CI | **buyer-mobile now passes** | was failing on every prior commit |

### Defects CI exposed, and their fixes

**1. The SBOM scan never read the SBOM.** `trivy-action` builds its command
positionally as `trivy "$scanType" "$scanRef"` with
`scanRef="${INPUT_SCAN_REF:-.}"`; the `input` field is only a tar-file
reference and is ignored for `scan-type: sbom`. Both steps silently ran
`trivy sbom .` and died with `SBOM decode error: unknown scanning is not yet
supported`. Fixed by passing the path through `scan-ref` (commit `698aa89f`).

**2. Provenance pointed at a commit that does not exist on the branch.**
On a `pull_request` event `github.sha` is GitHub's synthetic merge commit. The
first green SBOM recorded `faltu:source.sha = eb21ef94…`, which is not
`698aa89f` and is not on any branch. Fixed to
`${{ github.event.pull_request.head.sha || github.sha }}` so a PR artifact names
the head commit and a push/schedule artifact still names its own SHA.

**3. Eleven buyer-mobile suites had never executed.** `pnpm verify` runs only
`test:tsx`; the app's default `pnpm test` runs only in `mobile-ci.yml`, where
eleven files failed to load with `ERR_INVALID_URL_SCHEME` because
`readFileSync(new URL('./X', import.meta.url))` is given a non-`file:` URL under
happy-dom. They were missing the `// @vitest-environment node` docblock that the
other source-contract suites already carry. Added to all eleven; no assertion
changed. Result: 120 files / 911 tests pass.

**4. A journey test asserted a status the server reaches asynchronously.**
`assignOrder` commits the `DispatchAssignment` row and then performs the
`PACKED → ASSIGNED` order transition as a separate write, with a CAS-recovery
branch for the concurrent case. `getAssignedRider` polls the assignment, so the
test could read the order while it was still `PACKED`. The same file already
documents and polls this race inside `pickPackAndAssign`; two call sites did
not. Extracted that loop as `waitForAssigned` and used it in all three places.

### SBOM artifacts produced by CI

| Artifact field | Monolith | Gateway |
| --- | --- | --- |
| image id | `sha256:6f262ee9c07a…` | `sha256:3d0f695e36ce…` |
| digest source | `unavailable-local-id-only` | `unavailable-local-id-only` |
| npm components | 280 (36 direct) | 172 (5 direct) |
| deb components | 80 | 80 |
| scan target | `node-pkg` present, 0 findings | `node-pkg` present, 0 findings |

The scan step now reports `scan-ref: monolith-sbom.cdx.json` in its resolved
inputs, and the Trivy output lists `app/node_modules/.pnpm/…` `node-pkg`
targets, so the JavaScript closure is inside the scan.

### Measured limit: the npm count is a `.pnpm` population count

The local build at `5bbd07c4` reported 292 npm components and the CI build
reported 280 for the same source. The delta is twelve packages present in the
local image's `node_modules/.pnpm` — `react`, `react-dom`, `scheduler`,
`@types/react-dom`, `source-map-js`, `magicast`, `@babel/parser`,
`@babel/types`, and four `@babel/*` helpers. `node_modules/.pnpm` in the local
image holds exactly 292 entries, matching the reported count, and
`require.resolve('react')` from `/app` fails, so at least some of those entries
are present but unreachable.

Cause: `pnpm deploy --prod --legacy` copies the installed tree rather than
resolving a fresh production closure, so a warm pnpm store yields a superset.
The CI image is leaner (280) and its compose startup smoke passes.

This is recorded as a known limit rather than fixed: over-reporting packages in
a vulnerability SBOM is the safe direction, and no reachable package is
missing — the `--expect` gate passed in both builds. The count must not be read
as a reachable-dependency count. A future change to `pnpm deploy` without
`--legacy` would need its own verification, because the workspace-symlink
handling is what forced `--legacy` in the first place.

### Still red, unchanged, and why

| Check | Cause | Disposition |
| --- | --- | --- |
| Secret history scan | 14 synthetic fixtures/placeholders across full history | Fixing means rewriting history or a config allowlist; both need owner approval |
| Pull request dependency review | `403` on the dependency-graph compare API (no GHAS entitlement) | Fail-closed replacement proposed; needs owner approval |
| Docker Trivy HIGH,CRITICAL | 50 unfixed Debian trixie advisories, 0 with a fix available | Base-image risk register in Phase 4; no suppression added |

## Phase 7 — independent QA verdict and the findings it produced

Independent `qa-reliability` review at `2feda2c3`, review-only, ten claims:

| Claim | Verdict |
| --- | --- |
| C1 serialized queue, network outside the lock, re-read, exact-record removal, coalesced flush | PASS |
| C2 record survives storage and network failure, removed only on 2xx | PASS (expiry has a deliberate no-network exception) |
| C3 bounded at 5, eviction logged after the write, unreadable read skips the write | PASS |
| C4 unparseable blob cleared instead of blocking forever | PASS |
| C5 generation fence, single-flight refresh, generation resolved per call | PASS (qualified: a client with no generation source skips the final fence) |
| C6 no unkeyed mutation replay, including `Request`-carried methods | PASS |
| C7 the eleven test files only gained the environment docblock | PASS — diff is 11 files, +1 line, 0 deletions |
| C8 `waitForAssigned` weakens no assertion | PASS |
| C9 no vulnerability suppression added | PASS — `ignore-unfixed` 0 matches, no allowlist file |
| C10 workflow parses, SBOM passed via `scan-ref`, `--source-sha` names the head | PASS |

QA also ran the suites itself: 44 targeted provider/transport tests, 52 api-client
tests, and the full 120-file / 911-test app suite, all passing.

### Fixed from the QA findings

| Finding | Fix |
| --- | --- |
| The `/auth/logout` fetch had no timeout, so a hung request kept `flushInFlight` set forever and wedged every later flush | `AbortController` with a 10 s bound; the record survives, as with any other network failure |
| When the session ended during a refresh, the 401 retry copied the original headers and replayed the retired bearer | The header api-client injected is removed when no current token exists; a caller-supplied `Authorization` is left alone |

Both have regression tests that were checked against the pre-fix code: the
retired-bearer test fails with the fix removed, and the timeout test fails
(plus seven cascading failures, because the hung flush poisons later tests).

### Confirmed in CI at `2feda2c3`

| Check | Result |
| --- | --- |
| Security — container/SBOM | success; artifact `source.sha = 2feda2c3…`, 280 npm / 80 deb |
| CI | success — `integration` green, so `waitForAssigned` holds under CI |
| Mobile CI — buyer-mobile tests | success |
| Mobile CI — native Android debug builds | restaurant, delivery, dark-store, picker success; buyer-mobile in progress at the time of writing |

### Not fixed, recorded

Shuffled execution (`--sequence.shuffle --sequence.seed=777`) makes two
unrelated suites fail: `biometric.test.ts` ("requireBiometric returns false when
auth fails") and `HomeContext.test.tsx` (pull-to-refresh retry). Neither touches
the session code and neither fails in the normal order, so they are pre-existing
within-file isolation defects, not regressions from this PR. Seed 1 passes all
120 files.

### Integration determinism repaired after the first attempt at `9721e303`

`integration` failed again, in a different file and the opposite direction:
`dispatch-assignment-recovery.integration.test.ts` asserted exact **global**
sweep counts (`{stalled: 1, reconciled: 1}` and `{stalled: 0, reconciled: 0}`),
while `reconcileStalledAssignments` scans the whole shared database. A fixture
belonging to another file changed the global total.

This is the same class the lessons ledger already records. Fixed the same way:
assert on the fixture's own `status`/`version` and on
`reconciled >= 1`, and prove idempotence by showing the fixture does not move
again. No assertion about this fixture was removed.

Verified locally against a harness-provisioned disposable database
(`TEST_DATABASE_URL=…faltudb_test_pr425`, dedicated Redis on 6390):
15 tests / 1 file pass. A dedicated Redis was used rather than flushing the
shared instance.

## Phase 8 — final state

`83975d58` is the last commit that changes code. Everything below was measured
at that SHA. The commits after it are documentation only.

| Workflow | Job | Result |
| --- | --- | --- |
| CI | gate, docker, integration, Required CI result | **success** |
| Security | container/SBOM | **success** |
| Security | production dependency audit | success |
| Security | secret history scan | failure — 14 synthetic fixtures (owner decision) |
| Security | pull request dependency review | failure — 403, no GHAS entitlement (owner decision) |
| Docker | validate, build, integration, compose smoke | **success** |
| Docker | Trivy `HIGH,CRITICAL` | failure — 50 unfixed Debian advisories (Phase 4) |
| Mobile CI | buyer-mobile, picker, dark-store, restaurant, delivery tests | **success** |
| Mobile CI | Android debug: picker, delivery, restaurant, dark-store | **success** |
| Mobile CI | Android debug: buyer-mobile | failure — pre-existing |

Two failures in this table were infrastructure, not code, and both were re-run:

- The first `Compose startup smoke` attempt died on
  `failed to resolve reference "docker.io/moby/buildkit:buildx-stable-1"` — a
  Docker Hub auth/network failure on the runner, followed by
  `No such container: redis-test`. The re-run passed.
- The same run's Trivy job was `cancelled`; the re-run executed and failed on
  the known advisories, which is the expected result.

### The buyer-mobile Android failure is pre-existing

It fails or is cancelled on every recent commit, including `e2031b46`, which
predates the auth, SBOM and test fixes:

| Commit | Job | Window |
| --- | --- | --- |
| `e2031b46` | failure | 03:35:37 → 03:58:54 |
| `698aa89f` | cancelled | 07:15:02 → 07:36:03 |
| `2feda2c3` | cancelled | 07:36:06 → 08:00:12 |
| `9721e303` | cancelled | 08:00:14 → 08:12:20 |
| `83975d58` | failure | 08:12:26 → 08:38:26 |

Each attempt ends after roughly 23–26 minutes with `Gradle assembleDebug` still
running, against a 45-minute job budget, and the job log blob for the failed run
is not retrievable (`BlobNotFound`). The cause is therefore **unknown, not
claimed** — it is not reproduced by the other four apps, whose Android builds
pass on the same commit. The earlier audit recorded a disk-space failure for
this job; no disk message appears in the retrievable logs, so that explanation
is not confirmed here.

### What remains unverified

- No CI run has executed the new SBOM/digest artifacts on a pushed branch other
  than this one, and `docker builder prune -f` sufficiency on a cold runner is
  still untested.
- The `401`-forever residual risk (a record whose credential was rotated before
  the flush) is unchanged and bounded by the 24 h TTL.
- The two genuine test-isolation defects found by shuffling
  (`biometric.test.ts`, `HomeContext.test.tsx`) are unfixed and out of scope.

## Session 4 — 2026-12-03 — post-Phase-8 test commit and same-session 401 retry

**Start head:** `43d7b948a` on `infra/docker-github-integration-master`
(32 commits ahead of `master` `e6168545`). Phase 8 was measured at `83975d58`;
three commits followed: `bb3b45a65` (docs), `7c62ed688` (biometric test fixture)
and `43d7b948a` (delayed-read test). The first full gate in this session ran
after the implementation fix below and **before** its three negative tests.

### Defect found at the head

The test added in `43d7b948a` failed deterministically in two executions
(1 of 9 tests): `AssertionError: expected { ok: false } to deeply equal
{ ok: true, value: [] }` at `session-retry.test.ts:112`.

Sequence: two authenticated reads start with `account-a-old`. `/me` receives its
401, refreshes to `account-a-new` and retries successfully. `/orders` receives
its old-token 401 only after that refresh. The client rejected it because
`tokenAtFailure !== token` was checked before the stable logical session
generation, so a same-session rotation was indistinguishable from an account
switch.

### Fix — commit `67dc13227`

`packages/api-client/src/index.ts`:

- capture `genAtSend` together with the sent token;
- on 401, when the token changed but `getSessionGeneration` is configured,
  `genAtSend` is non-null and still equals the current generation, allow one
  retry without starting a second refresh;
- keep the post-read generation fence, the no-generation rejection, the
  anonymous mutation refusal and the single-retry bound.

`packages/api-client/src/session-retry.test.ts`: negative coverage for an
account switch, a logout and a generation change during the retry-credential
read. Removing the post-read fence makes the last case fail; the test is not
decorative.

### Local evidence

| Command | cwd | Exit | Result |
| --- | --- | --- | --- |
| `pnpm exec vitest run packages/api-client/src/session-retry.test.ts` | worktree | 0 | 12/12 |
| `pnpm exec vitest run packages/api-client/src` | worktree | 0 | 4 files, 53/53 |
| `pnpm typecheck` | worktree | 0 | clean |
| `pnpm exec eslint packages/api-client/src/index.ts` | worktree | 0 | clean; the test file matches the repo ignore pattern |
| `pnpm check:monorepo` | worktree | 0 | PASS=195, FAIL=0, WARN=48 |
| `docker compose config --quiet` (CI env values) | worktree | 0 | valid |
| `pnpm verify` | worktree | 0 | 434 files / 4354 pass, 1 expected fail, 1 skipped; buyer-mobile 24 files / 255 pass. Run after the implementation fix, before the three negative tests |
| second `pnpm verify` | worktree | 137 | killed during `eslint` when the tool server restarted; host had 1.7 GiB available and 3.6/4.0 GiB swap in use. Not counted as a code failure; the affected gates were run individually above |

### Historical credential scan

A redacted `gitleaks:v8.30.1` run against the local object store reported
**12** findings, all `private-key` / `generic-api-key` / `sentry-access-token` /
`gcp-api-key` patterns inside `.pnpm-store/v10/files/...` blobs at unreachable
commit `f76837e0a`. The tracker's reconciled total is **14**; the two extra are
synthetic idempotency fixtures in
`packages/modules/supplier/src/routes.receipt-idempotency.test.ts` on commits
not reachable from this branch. No value was printed, no live credential was
found, and nothing was suppressed.

### Exact-head GitHub Actions — still blocked

Re-ran CI run `46964650813` at `43d7b948a` (attempt 2). All four jobs completed
in 2 seconds with `runner_id: 0`, an empty runner name and **0 steps**:

> The job was not started because recent account payments have failed or your
> spending limit needs to be increased. Please check the 'Billing & plans'
> section in your settings

The same pattern held for the Docker, Security and Mobile CI runs created at
`2026-12-02T20:33:30Z`. This is an account-level blocker; no workflow or gate was
weakened and no rerun produced application output.

### PR reconciliation (measured, not merged)

| PR | State | Files | Shared with #425 | Disposition |
| --- | --- | --- | --- | --- |
| #408 | open, draft | 9 | 9 | Same auth surface, no commit ancestry. #425 carries the later reviewed implementation (late generation resolution, logout bound, QA/security fixes). Do not merge both; after #425 lands, rebase #408 to drop the duplicated files. Owner decision |
| #409 | open, draft | 86 | 18 | Broad feature integration; shares auth/checkout files but is not an ancestor. Do not combine; rebase after #425 |
| #424 | open, CONFLICTING | 68 | 6 | Docker workflow duplicate. #425 supersedes it with compose validation, image build, integration, startup smoke and Trivy jobs. Recommend close after #425; not closed here |
| #429 | open, draft | 2 | 0 | Independent inventory idempotency work. Must not be combined |

### Merge disposition

**BLOCKED.** The PR remains draft; every exact-head required workflow executes
zero steps because of account billing; there is no approving review. Merging
would require bypassing the required checks, which this session did not do.

### Not re-run in this session

- Backend integration suite, COD lifecycle smoke and authenticated WebSocket
  smoke: no backend or script changed after `83975d58`; the Phase 8 runs
  (`pnpm test:integration`, `pnpm demo:cod`, `pnpm ws:smoke`) remain the latest
  evidence. The delta in this session is `packages/api-client` and its test.
- Docker image rebuild and Trivy rescan: no Dockerfile, compose or runtime
  dependency changed after `83975d58`; Phase 5/8 image and scan evidence stands.
- Android debug builds: no production mobile code changed in this session (one
  test fixture only); CI remains blocked before runner allocation.

