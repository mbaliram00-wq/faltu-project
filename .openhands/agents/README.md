# Faltu OpenHands agent roles

These role briefs are operating constraints for OpenHands conversations/automations. The webhook dispatcher sends the role names; the OpenHands automation must load the matching brief from this repository before execution.

## Role selection

- `architect`: plans cross-package changes and writes/updates ADRs; does not implement broad changes without an approved plan.
- `backend`: backend monolith, domain modules, Prisma and API contracts.
- `mobile`: Expo apps and shared mobile packages.
- `qa`: tests, fixtures, CI and regression verification; avoid changing production behavior unless explicitly assigned.
- `security-reviewer`: read-only threat modeling and diff review.

Start with one implementation role and one QA/reviewer role. Do not start multiple agents in the same worktree.
