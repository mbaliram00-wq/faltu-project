# Security Policy

**Last Updated:** 2026-07-25

This document is the **vulnerability disclosure** policy for the WerOne repository (GitHub security tab).

Architecture and control details live in **[docs/SECURITY.md](docs/SECURITY.md)**.

---

## Supported versions

| Branch / artifact | Supported |
| --- | --- |
| `main` | Yes |
| Older images / forks | Best effort |

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

1. Prefer GitHub **Private vulnerability reporting** (Security → Report a vulnerability) if enabled on this repository.
2. Otherwise email the maintainers listed in [docs/GOVERNANCE.md](docs/GOVERNANCE.md) / CODEOWNERS.
3. Include: description, impact, reproduction steps, affected commit/image if known.

We aim to acknowledge within **72 hours** and provide a remediation plan for confirmed issues.

## Safe harbor

Good-faith research that:

- avoids privacy violations, service degradation, and data destruction
- promptly reports findings

…will not result in legal action from project maintainers for that research.

## Secrets found in the repo

If you discover a live secret:

1. Report privately immediately.
2. Do not share the secret further.
3. Maintainers will rotate credentials per [docs/SECRETS_MANAGEMENT.md](docs/SECRETS_MANAGEMENT.md).

## Related docs

- [docs/SECURITY.md](docs/SECURITY.md) — threat model & controls
- [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md) · [docs/AUTHORIZATION.md](docs/AUTHORIZATION.md)
- [docs/PRIVACY.md](docs/PRIVACY.md) · [docs/COMPLIANCE_MATRIX.md](docs/COMPLIANCE_MATRIX.md)
- [docs/DEPENDENCY_MANAGEMENT.md](docs/DEPENDENCY_MANAGEMENT.md)
