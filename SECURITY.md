# Security Policy

**Last Updated:** 2026-11-16

This document is the **vulnerability disclosure** policy for the Faltu repository (GitHub security tab).

Architecture and control details live in **[docs/SECURITY.md](docs/SECURITY.md)**.

---

## Supported versions

| Branch / artifact | Supported |
| --- | --- |
| `master` | Yes |
| Older images / forks | Best effort |

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

1. Prefer GitHub **Private vulnerability reporting** (Security → Report a vulnerability) when enabled for this private repository.
2. If that feature is unavailable, contact the repository owner through an already-known private channel; do not publish exploit details in an issue.
3. Include: description, impact, reproduction steps, affected commit/image if known. Never attach live credentials or customer data.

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
