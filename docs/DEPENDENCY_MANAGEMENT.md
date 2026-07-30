# Dependency Management

**Last Updated:** 2026-07-25
**Status: Implemented (policy)** — tooling matches repo; automated Dependabot optional.

> **Related:** [SECURITY.md](./SECURITY.md) · [MONOREPO.md](./MONOREPO.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md)

---

## 1. Package manager

| Rule | Detail |
| --- | --- |
| Only **pnpm** | `packageManager`: `pnpm@10.33.0` |
| No npm/yarn lockfiles | Do not commit `package-lock.json` / `yarn.lock` |
| Node | `>=24` per root `engines` |

## 2. Lockfile

- Single root `pnpm-lock.yaml` is authoritative.
- Commit lockfile changes with the dependency PR.
- CI installs from lockfile (`pnpm install`).

## 3. Adding a dependency

1. Justify in PR (why not stdlib / existing package).
2. Prefer workspace packages (`@faltu/*`) for shared code.
3. Add with `pnpm add <pkg> --filter <workspace>`.
4. Run `pnpm verify`.
5. Note license (avoid strong copyleft in proprietary core without legal review).

## 4. Built dependencies allowlist

Root `package.json` → `pnpm.onlyBuiltDependencies` currently allows Prisma and related native builds. Do not broaden without security review.

## 5. Overrides

Use `pnpm.overrides` sparingly for CVE force-bumps (example: `shell-quote`). Document the CVE in the PR.

## 6. Audit cadence

| Cadence | Action |
| --- | --- |
| Monthly | `pnpm audit` (or equivalent) + triage |
| On CVE alert | Patch or override; expedite release |
| Major upgrades | Dedicated PR; full `pnpm verify` + integration |

## 7. SBOM (Planned)

Generate SBOM in CI at image build time for production compliance. Not required for Stage 1 local dev.

## 8. Versioning workspace packages

Packages are `private: true` at `0.1.0`. No npm publish pipeline.

## 9. References

- [SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md)
- [RELEASE_PROCESS.md](./RELEASE_PROCESS.md)
