# Faltu OpenHands agent roles

These role briefs are trusted repository instructions for OpenHands Cloud conversations. The GitHub dispatcher starts one fresh Cloud conversation for each accepted issue event; the agent must load the appropriate role brief from the selected repository before editing.

## Role selection

- `architect`: plans cross-package changes and writes/updates ADRs; does not implement broad changes without an approved plan.
- `backend`: backend monolith, domain modules, Prisma and API contracts.
- `mobile`: one explicitly scoped Expo app or shared mobile package.
- `qa`: tests, fixtures, CI and regression verification; avoid changing production behavior unless explicitly assigned.
- `security-reviewer`: read-only threat modeling and diff review.

Use exactly one implementation role per issue attempt. Perform QA self-review in the same conversation to avoid unnecessary parallel model/sandbox cost. Do not create additional agent conversations unless the repository owner explicitly authorizes them. Never share a writable worktree.
