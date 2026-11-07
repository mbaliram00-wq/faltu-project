# Faltu ChatGPT engineering team

Reusable specialist profiles and review lenses for ChatGPT-assisted repository work. These do **not** create separate persistent agents or background workers.

- `product-architect.md`: outcomes, architecture, module boundaries and sequencing.
- `backend-data.md`: Express, domain packages, Prisma/PostgreSQL, Redis and API contracts.
- `mobile-ux.md`: one assigned Expo role app and operational UX.
- `qa-reliability.md`: acceptance criteria, regression tests, failure paths and CI evidence.
- `security-privacy.md`: read-only threat modeling and code review.
- `devops-observability.md`: CI/CD, infrastructure, telemetry, rollback and cost.

ChatGPT selects one primary implementation lens and relevant reviewers, inspects the repository before changes, avoids concurrent shared-file writers, and reports exact evidence. Humans retain approval for sensitive changes, merges and deployments.

Read `AGENTS.md` and `docs/standards/AI_AGENT_OPERATIONS.md` first.