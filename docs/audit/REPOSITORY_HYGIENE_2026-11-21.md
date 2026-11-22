# Repository hygiene cleanup — 2026-11-21

**Last Updated:** 2026-11-21  
**Status:** Partial — GitHub-source changes applied on the draft portfolio consolidation branch; local/CI test execution and Docker build verification remain blocked.

## Scope and baseline

- Repository: `mbaliram00-wq/faltu-project`; branch: `cleanup/app-portfolio-consolidation`; PR [#295](https://github.com/mbaliram00-wq/faltu-project/pull/295).
- Verified private repository write access, branch and PR draft status, root `AGENTS.md`, 14 direct app workspace manifests, pnpm lockfile, backend composition/schema references and test/build gate wiring before changing files.
- Git recursive tree was not truncated. The active tree contained **12 standalone root PNG screenshots (2,294,058 bytes / 2.19 MiB)**; exact-filename GitHub code searches found no references.
- Root `package.json` was malformed on the draft branch (extra trailing comma in the React override map); the base `master` version parsed. The draft package JSON was repaired without changing dependency versions.

## Removed from the active tree

Single atomic tree deletion at commit `ccc312ce19bdfff057de7f3d779b0a7f381eb3ae`:

- `grocery-buy-again-heart.png`, `grocery-buy-again-rail.png`, `grocery-journey-cart.png`
- `grocery-location-changed.png`, `grocery-location-pin-added.png`, `grocery-pdp-variant-sku.png`
- `home-cuisine-rail.png`, `home-cuisine-search.png`, `home-refresh-filtered.png`, `home-switch-filtered.png`
- `imported-grocery-mid.png`, `imported-grocery-top.png`

These images remain retrievable from Git history. This was **not** a history rewrite or storage-pack purge; no claim about remote historical storage shrinkage is made.

## Prevention and build-context cleanup

- `.gitignore`: ignore root-level raster screenshots, `.env.*` secrets (with example-file exceptions), editor conflict files and OS thumbnails.
- `docs/scripts/check-repo-hygiene.mjs`: pure, unit-testable rules; scans only `git ls-files --cached`, reports and fails for tracked root images, build outputs, temp files and private runtime env variants. Never deletes developer files. `pnpm check:repo-hygiene` is included in root `pnpm verify` and `pnpm check:monorepo`.
- `docs/scripts/check-repo-hygiene.test.mjs`: authored tests cover rejected artifacts, permitted docs/native resources, deterministic classification and Docker context contract.
- `.dockerignore`: excludes agent skill bundles, OpenCode instructions, GitHub workflow/MCP configs, audit/research materials and documentation screenshots from API/gateway image contexts. **Preserves** `docs/openapi.json` and `docs/openapi.yml` for the monolith. This changes build context, not tracked repository history.
- Root `README.md` and `AGENTS.md` now document the tracked-file check.

## What deliberately remains

- `docs/assets/buyer-mobile-shots/*`: real visual regression/audit evidence. Preserve until reviewed, versioned replacement exists.
- `.agents/skills/archify/*` (roughly 7.9 MB): installed agent skill files/assets; do not strip without checking skill manifests and consumers. Excluded from backend Docker contexts instead.
- Android `gradle-wrapper.jar`, debug signing inputs, mipmap/splash resources and generated-looking React Native files: required for checked-in native projects; no deletion without Gradle verification.
- `docs/openapi.json` and `docs/openapi.yml`: published API contract; do not delete an apparently generated JSON file that runtime/docs checks consume.
- Prisma migration directories, including apparently identical SQL blobs: retain migration ledger and baseline compatibility.
- Domain modules, supplier replenishment/receipt APIs, the supplier-web operations client, payment/ledger/order history and inventory authoritative state.

## Review and verification

**Observed through GitHub connector (read-only/statics after writes):**

- Source-only recursive tree inspection after deletion: no remaining root images or tracked paths matching the hygiene classifier.
- All **48** currently tracked `package.json` files parsed as valid JSON in the connector review (this includes the skill manifest and root).
- No backend domain packages or database schema/migration files were deleted in this cleanup.
- New/changed text files were fetched again and compared with submitted content; the deletion commit tree was checked before updating the branch ref.

**Not run:** `pnpm install --frozen-lockfile`, `pnpm check:repo-hygiene`, Vitest, `pnpm verify`, PostgreSQL/Redis tests, Docker build-context or image builds, Android APKs, browser/device UAT and runtime role permission testing. Historical Actions failed with `runner_id=0` and zero steps; see [runner issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54). Do not count source inspection or authored tests as passed CI.

## Required acceptance

1. Obtain an actual runner; execute `pnpm install --frozen-lockfile` and `pnpm check:repo-hygiene` on the exact PR head, then the full `pnpm verify` and integration gates.
2. Verify both backend Docker builds and `/health` endpoints; confirm API docs are present within the image. Compare context sizes and check no sensitive local files are shipped.
3. Complete independent security/QA review, supplier receipt parity and five-app native/mobile checks from [APP_PORTFOLIO_PARITY_2026-11-21.md](APP_PORTFOLIO_PARITY_2026-11-21.md). Keep PR draft until the evidence exists.

**Ownership:** backend/DevOps for Docker context and frozen builds; QA for hygiene tests and acceptance; security for env/secret boundaries; Mobile Platform for native-asset preservation. Specialist agent profiles were reviewed but no agents were independently executed in this GitHub-only session. The REA harness was not run.


## Follow-up: complete test catalog and zero-write freshness checks

A further source review found `scripts/sync-test-catalog.mjs` was excluding all tests under `scripts/` and `docs/scripts/` despite Vitest collecting them. The generator now collects the corresponding `.test.ts` and documentation-tooling `.test.mjs` files, without incorrectly including the externally managed `.agents/skills/archify/test/*.test.mjs` Node tests.

- Audited GitHub tree against `docs/TEST_CATALOG.md`: **357 catalog rows = 357 matching discovered test files**; **336 unit** and **21 integration** paths, each section exactly source-sorted with no omissions/duplicates. This compares file paths and newly added suite declarations, **not actual test success**.
- Added a regression assertion around `render()` to verify tooling-suite discovery and the agent-skill exclusion; adjusted source catalog counts to reflect AST-recognized declarations rather than naïve regex matches inside test strings.
- Replaced `--check`'s temporary-directory/write/read sequence with a direct in-memory `render()` comparison, so ordinary freshness checks no longer leave local temporary files.
- The generator itself still writes `docs/TEST_CATALOG.md` only when explicitly invoked **without** `--check`. Real `pnpm check:docs`, Vitest and CI remain unexecuted.
