# Project Governance

**Last Updated:** 2026-07-25
**Status: Implemented (lightweight)**

> **Related:** [CONTRIBUTING.md](./CONTRIBUTING.md) · [DECISIONS.md](./DECISIONS.md) · [LICENSE](../LICENSE) · root [SECURITY.md](../SECURITY.md) · [.github/CODEOWNERS](../.github/CODEOWNERS)

---

## 1. Purpose

Define how decisions are made, how contributions are accepted, and how security issues are handled for the WerOne monorepo.

## 2. License & IP

- Repository is **proprietary** — see root [LICENSE](../LICENSE).
- Contributions are accepted under project terms in CONTRIBUTING.md.

## 3. Decision rights

| Decision type | Mechanism |
| --- | --- |
| Architecture | ADR in `docs/adr/` + index in DECISIONS.md |
| Product scope | PRD / ROADMAP |
| Day-to-day code | PR review per CODEOWNERS |
| Security exceptions | Security owner approval |

## 4. Code review

- At least one approving review before merge to `main` (recommended branch protection).
- CI green required ([CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md)).
- Docs/API contract checks are merge gates when API changes.

## 5. CODEOWNERS

See `.github/CODEOWNERS` for default reviewers. Keep paths updated when packages move.

## 6. Security disclosure

Follow root [SECURITY.md](../SECURITY.md). Do not file public issues for vulnerabilities.

## 7. Code of conduct

Be respectful and professional in issues, PRs, and chat. Harassment or abuse is not tolerated; maintainers may block or revert contributions.

## 8. Communication

| Topic | Channel (fill for your org) |
| --- | --- |
| Engineering | Team chat |
| Incidents | On-call channel ([ON_CALL.md](./ON_CALL.md)) |
| Releases | Eng + product ([RELEASE_PROCESS.md](./RELEASE_PROCESS.md)) |

## 9. References

- [NAMING.md](./NAMING.md)
- [standards/documentation-excellence.md](./standards/documentation-excellence.md)
