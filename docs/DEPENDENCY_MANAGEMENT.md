# Dependency Management

**Last Updated:** 2026-11-16
**Status: Partially automated** — Dependabot, dependency review, production audit, container scans and SBOM workflows are committed on the security branch; exact-head CI verification is pending.

> **Related:** [SECURITY.md](./SECURITY.md) · [MONOREPO.md](./MONOREPO.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY_RELEASE_GATE.md](./SECURITY_RELEASE_GATE.md)

## 1. Package manager

| Rule | Detail |
| --- | --- |
| Package manager | `pnpm@10.33.0` only |
| Lockfile | Single root `pnpm-lock.yaml`; CI uses `pnpm install --frozen-lockfile`. |
| Runtime | Node `>=26` per root `engines`. |

## 2. Pull-request and scheduled automation

- `.github/dependabot.yml` checks root npm dependencies, GitHub Actions and both backend Dockerfiles weekly.
- Security workflow runs `pnpm audit --prod --audit-level=high` and retains a full advisory JSON artifact.
- Pull requests run `actions/dependency-review` and fail on high/critical dependency changes.
- Gitleaks scans the full fetched Git history and working tree with redaction enabled.
- Trivy scans both backend images for critical vulnerabilities and generates CycloneDX SBOM artifacts.
- CodeQL runs only when repository variable `ENABLE_CODEQL=true`; it remains conditional until private-repository code-scanning access is confirmed.

## 3. Adding or updating a dependency

1. Justify why the package is needed and why an existing dependency or Node standard library is insufficient.
2. Prefer workspace packages (`@faltu/*`) for shared code.
3. Update the lockfile with pnpm and keep the change in the same PR.
4. Run `pnpm verify` and the affected app/module integration tests.
5. Note license, package provenance and postinstall/build-script needs.
6. Treat auto-generated Dependabot updates as proposals; batch upgrades only when compatibility and tests support them.

## 4. Build scripts and action supply chain

- Root `pnpm.onlyBuiltDependencies` is the native build allowlist; do not broaden without review.
- GitHub Actions references in CI are pinned to full commit SHAs, not mutable major tags.
- Avoid `curl | bash` installers in CI; when unavoidable, pin the release and verify a checksum/signature.
- Do not introduce unpinned Docker base images or floating production image tags.

## 5. Audit cadence and severity policy

| Cadence | Action |
| --- | --- |
| Every PR | Dependency review; production dependency gate; secret-history scan; backend container scan/SBOM. |
| Weekly | Dependabot and scheduled security workflow. |
| On advisory | Verify production reachability, patch/override, test and release without waiting for the monthly cycle. |
| Major upgrades | Dedicated PR with complete `pnpm verify`, integration and native build acceptance. |

Do not suppress an advisory solely because it is transitive. Record the dependency path, runtime reachability, exploit prerequisites and compensating controls. The previous November 7 advisory inventory is historical and must not be treated as the current lockfile count.

## 6. SBOM and image provenance

Every security workflow container build produces a CycloneDX SBOM artifact for the monolith and WebSocket gateway. These are workflow artifacts, not yet a signed/retained registry-attached release SBOM. Add image signing and registry provenance before a scaled production release.

## 7. References

- [SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md)
- [RELEASE_PROCESS.md](./RELEASE_PROCESS.md)
