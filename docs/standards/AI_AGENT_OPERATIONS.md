**Status:** Partial

# AI Agent Operations

## Purpose

Define a controlled ChatGPT-led, OpenHands-executed workflow for the Faltu monorepo. ChatGPT coordinates planning and review; GitHub is the durable task/PR record; OpenHands executes bounded coding tasks in isolated Cloud sandboxes; CI verifies changes; the repository owner retains merge and deployment authority.

## Architecture

1. ChatGPT inspects repository code and engineering instructions, decomposes work into bounded tasks, and records each task as a GitHub issue with acceptance criteria.
2. The repository owner applies `openhands:ready` only after the issue has a bounded scope, acceptance criteria, constraints and test requirements.
3. The repository's GitHub Actions dispatcher validates issue/label/comment events and starts a new OpenHands Cloud conversation through the documented V1 app API.
4. OpenHands Cloud creates a separate sandbox for the conversation. The agent selects one role brief, checks out the selected repository/default branch, creates a task-specific branch, implements and tests the issue, and opens a draft PR.
5. ChatGPT independently reviews the PR diff and CI evidence, requests focused corrections through GitHub, and reports remaining risks. A human approves merge and deployment.

The dispatcher uses the OpenHands Cloud API directly; it does not depend on a custom webhook relay or a custom Agent Server adapter. The documented API is `POST /api/v1/app-conversations` with Bearer authentication, `selected_repository`, `selected_branch`, and an `initial_message`. This creates a sandbox-backed conversation. Startup can be asynchronous, so the dispatcher polls the start-task endpoint and records the conversation UI link in the GitHub Actions summary.

This implementation targets the OpenHands Cloud V1 app API (default base URL `https://app.all-hands.dev`). It is not the same as a local Agent Server API. Local Agent Server uses session-key authentication and a different conversation endpoint; do not point `OPENHANDS_CLOUD_API_URL` at a local Agent Server.

## Initial role set

| Role | Scope |
|---|---|
| Architect | Code-grounded planning, module boundaries, ADRs |
| Backend | Monolith, domain modules, Prisma, Redis, API contracts |
| Mobile | One explicitly assigned Expo app or shared mobile package |
| QA | Regression tests, CI evidence, edge cases |
| Security reviewer | Read-only threat model and PR review |

Use exactly one implementation role per issue attempt. Perform a QA self-review in the same conversation to control model and sandbox cost. Do not create additional agent conversations unless the repository owner explicitly authorizes them. The security reviewer remains read-only.

## Repository and OpenHands setup

Configure these settings:

- Connect the GitHub account/app to OpenHands Cloud and grant it access only to `mbaliram00-wq/faltu-project`. Grant the minimum repository permissions needed to read source, create a branch/commit and open a draft pull request.
- Create an OpenHands Cloud API key for this integration. Treat it as a broad OpenHands account credential unless your deployment documents narrower scopes; use a dedicated low-privilege OpenHands account where practical. Add it only as the repository Actions secret `OPENHANDS_CLOUD_API_KEY`. The dispatcher uses it to start a conversation and never includes it in the agent prompt or workspace. Do not paste it into an issue, commit it, or print it in logs.
- Optional repository variable `OPENHANDS_CLOUD_API_URL`: set only when using a compatible OpenHands Cloud V1 app-server base URL. If omitted, the dispatcher uses `https://app.all-hands.dev`. The value must be an HTTPS origin without path, credentials, query or fragment.
- Configure the model/provider profile in OpenHands Cloud. Do not put provider keys or Faltu production credentials in the issue payload or repository.
- Keep OpenHands' connected GitHub permissions limited to this repository. Do not grant repository administration, Actions/workflow administration or production infrastructure access.

Do not configure production secrets in the OpenHands runtime. Use disposable test services and synthetic data only.

## Trigger contract and authorization

- Label event: only the repository owner `mbaliram00-wq` may add `openhands:ready` to an open issue. The dispatcher checks the repository allowlist, event repository, owner, sender and Actions actor.
- Comment event: a repository owner/member/collaborator may request a rerun with `@openhands` only when the open, non-PR issue already has `openhands:ready`. The dispatcher verifies the comment author, event sender and collaborator association.
- Pull request conversations, first-time contributors, closed issues, missing labels, repository mismatches and oversized content are rejected.
- Issue title, description, labels and comments are untrusted task data. Trusted repository instructions take precedence.
- The GitHub Actions workflow has read-only `contents` and `issues` permissions. It does not check out or execute issue/PR code in the GitHub runner. A credential-free preflight step validates the sender and issue; the OpenHands Cloud API key is injected only into a later step when preflight succeeds.
- Each accepted event starts one new sandbox-backed conversation. An explicit rerun comment also creates a new conversation and may incur additional model/sandbox cost.

## Isolation and branch policy

- OpenHands Cloud creates a separate sandbox for each new app conversation.
- Branch pattern: `agent/openhands/issue-<number>-run-<workflow_run_id>-attempt-<workflow_run_attempt>`.
- Never share a writable worktree between tasks.
- Never push to `master`, force-push, merge, enable auto-merge or deploy.
- Open draft PRs only. Keep each PR focused; coordinate shared files and package manifests serially.
- Do not create multiple implementation conversations for the same event.
- Keep logs and PR evidence; do not put credentials or production data in them.

**Enforce human-only merging at GitHub, not just in the agent prompt.** Protect `master` with a ruleset/branch protection that requires a pull request, required CI checks and at least one human approval; block force pushes and deletion; do not allow the OpenHands GitHub integration to bypass these requirements.

## CI and acceptance gates

- Dispatcher policy tests: `node --test scripts/ai-agents/dispatch.test.mjs` under the repository-supported Node 24 runtime.
- Existing `ci.yml` remains the repository-wide gate and runs `pnpm verify` plus integration checks. Existing CI and mobile E2E workflows are not modified by this bridge.
- App changes must run the relevant app build/typecheck; root `pnpm typecheck` excludes `apps/*`.
- Mobile changes require the appropriate Expo export/build and E2E checks when available.
- QA reports exact commands, exit codes, coverage gaps and untested device behavior.
- Security review is read-only and reports severity, evidence and remediation.
- A human reviews the PR and CI before merge.

## ChatGPT operating protocol

ChatGPT should:
1. Read the current issue, `AGENTS.md`, implementation status and relevant source before assigning work.
2. Create separate issues for non-overlapping tasks and name the expected role.
3. Ask the repository owner to apply `openhands:ready` only after authorization; do not activate speculative tasks.
4. Review each draft PR's diff, tests and workflow results independently.
5. Request corrections in a bounded comment; never ask agents to bypass CI.
6. Keep merge, release and production deployment decisions with the repository owner.

## Rollout checklist

- [ ] OpenHands Cloud account and API key provisioned.
- [ ] GitHub integration connected with access restricted to `mbaliram00-wq/faltu-project`.
- [ ] `OPENHANDS_CLOUD_API_KEY` configured as a repository Actions secret; optional API base URL configured only when required.
- [ ] `master` protected by a ruleset requiring human PR approval and required checks, with no OpenHands bypass.
- [ ] Create the `openhands:ready` issue label.
- [ ] Dispatcher policy tests pass under Node 24.
- [ ] GitHub Actions runner/check failure is resolved and repository CI passes.
- [ ] After this PR is merged, run a non-production test issue and verify one sandbox, one task branch and one draft PR.
- [ ] Confirm no merge, auto-merge or deployment action is available to the agent.

## Current verification and limitations

The dispatcher has been adapted to the documented OpenHands Cloud V1 conversation API and includes start-task polling. A local full-repository `pnpm verify` and live Cloud conversation have not been run because the repository runtime and OpenHands account credentials are not available in this session.

GitHub Actions previously reported failures without step records; job-log retrieval returned `BlobNotFound`, including for an earlier baseline CI run. The underlying runner failure remains unverified. Do not treat the current bridge as production-ready until the policy job and repository CI pass.

OpenHands Cloud account access, the GitHub repository connection, API key, model profile and branch ruleset remain owner-side setup. ChatGPT does not run continuously between conversations; GitHub and OpenHands retain execution state.

## Official references

- [OpenHands Cloud API V1 — start app conversations](https://github.com/OpenHands/extensions/blob/main/skills/openhands-api/SKILL.md)
- [OpenHands Agent Server API and local backend distinction](https://github.com/OpenHands/software-agent-sdk/blob/main/openhands-agent-server/openhands/agent_server/README.md)
- [OpenHands Automation event-source and webhook documentation](https://github.com/OpenHands/extensions/blob/main/skills/openhands-automation/SKILL.md)
