# Agent Instructions Audit — 2026-11-14

**Status:** Partial  
**Repository:** `mbaliram00-wq/faltu-project`  
**Audited baseline:** `master` at `861535b4c54b4dfb031b0ce2dca1c9e5475f7291`  
**Remediation branch:** `chore/agent-instructions-audit-20261114`

## Scope

Reviewed the root `AGENTS.md`, all 15 scoped OpenCode subagent profiles and the primary `faltu-lead` profile, the agent directory index, `docs/standards/AI_AGENT_OPERATIONS.md`, `docs/standards/OPENCODE_AGENT_TEAM.md`, `docs/README.md`, root package scripts and the documentation/workspace/environment checker entry points.

This was a GitHub source inspection and documentation change. No local repository checkout, OpenCode runtime, database, emulator or physical device was available in this execution. Runtime and local test results are therefore **not verified**.

## Findings and disposition

| Finding | Audit result | Remediation |
| --- | --- | --- |
| Root architecture/package counts can drift | The current root `AGENTS.md` does not state a module-package total. It now directs agents to source and the dated `IMPLEMENTATION_STATUS.md` inventory rather than copying historical counts into profiles. Inventory counts remain distinct: package directories, monolith imports and mounted routers are not interchangeable. | Keep volatile counts out of the root policy; use source-backed implementation inventory. |
| Verification command scope was ambiguous | `pnpm verify` calls `check:docs`; the docs script internally runs the environment-doc and workspace checks. These checks are not absent merely because they are not direct package-script entries. Integration, demo E2E and device runs remain separate. | Documented the indirect docs checks and the runtime coverage that `verify` does not provide. |
| Governance duplicated across files | Root policy, profile metadata and human-readable role summaries did not explicitly define which source wins. | Established precedence: root invariants → individual profile frontmatter for executable permissions → README index → operations/team documentation as explanatory routing/ownership summaries. |
| Agent inventory and permission shape were not mechanically checked | No dedicated validator was wired into the repository docs gate during this audit. | Added `docs/scripts/check-agent-instructions.mjs`, exposed it as `pnpm check:agent-instructions`, and wired it into `check:docs`. |
| OpenCode runtime behavior | V2 frontmatter is present in the reviewed profiles, but GitHub inspection cannot establish local CLI discovery or actual ordered allow/ask/deny behavior. | Added a manual runtime validation procedure. In this initial consistency-only phase, permissions were not broadened; the subsequent inventory remediation is separately recorded in [AGENT_OWNERSHIP_REMEDIATION_2026-11-14.md](AGENT_OWNERSHIP_REMEDIATION_2026-11-14.md) and includes narrowly scoped owner allowances plus explicit security approval gates. |

## New static validator

The validator checks:

- Every Markdown profile in `.opencode/agents/` (excluding the README) has frontmatter with a description, supported `mode`, positive `steps` and parseable ordered permission rules.
- Exactly one primary profile exists and it is `faltu-lead`; all other profiles are subagents.
- Each profile explicitly denies reads of `*.env` and `*.env.*`, with `.env.example` as the explicit environment-file exception.
- All profiles deny recursive subagent delegation.
- Subagents default-deny edits and do not receive catch-all edit or shell allowances.
- The lead's explicitly allowed child profiles match the discovered profile set.
- Each discovered profile is listed exactly once in the human-readable directory index.
- Every profile is referenced by the root guide, profile index and agent-team standard.
- Agent operations links both the directory index and team standard.
- The repository instruction-file discovery finds the root `AGENTS.md` and reports any nested `AGENTS.md` / `AGENT.md` files.

The script intentionally parses the constrained frontmatter convention used by this repository. It is not a general YAML parser and does not emulate OpenCode's permission engine.

## Verification command semantics

| Command | Intended evidence | Does not establish |
| --- | --- | --- |
| `pnpm check:agent-instructions` | Static profile inventory and policy-shape checks | OpenCode CLI parsing or runtime permission enforcement |
| `pnpm check:docs` | Documentation checks plus the agent-instruction validator | Application runtime or integration correctness |
| `pnpm check:monorepo` | Workspace, API, env, hook-order, docs and migration-chain checks | Full application E2E or device acceptance |
| `pnpm verify` | Configured package build, root typecheck, unit/coverage, buyer-mobile TSX tests, app coverage, lint, builds and static checks; agent validator runs through `check:docs` | Separate PostgreSQL/Redis integration suite, demo E2E, Maestro, emulator or physical-device certification |
| `pnpm test:integration` | PostgreSQL/Redis integration scenarios against a guarded disposable test database | Production readiness or real-provider behavior |
| `pnpm demo:e2e` / Maestro / device checks | The specific configured lifecycle or device flows that are actually executed | Untested flows or other device/OS combinations |

Always inspect the current `package.json` before relying on this matrix; keep it synchronized when scripts change.

## Required OpenCode runtime probes

Run on a disposable worktree/repository with no production credentials or data:

1. Record `opencode --version` and use the command supported by that CLI version (`opencode debug agents` for v2.3.0).
2. Run `opencode debug agents`; compare the 20 Faltu profile IDs with `.opencode/agents/` and classify built-in agents separately.
3. For representative reviewer, implementer and coordinator profiles, verify that permitted file reads/edits succeed, approval-gated operations request approval, and denied operations fail.
4. Verify that a child agent cannot launch another subagent.
5. Verify that secret files remain unreadable and that `.env.example` remains readable.
6. Save the CLI version, exact probe steps and results in the PR or CI artifact. Do not infer runtime correctness from this static validator.

## Acceptance status

- [x] Root instruction precedence and maintenance rules documented.
- [x] Profile permissions designated as the executable policy source of truth.
- [x] Profile index and team/operations documentation updated.
- [x] Static validator added and wired into the documentation gate.
- [x] Documentation index updated.
- [ ] Local `pnpm check:agent-instructions` and `pnpm verify` executed on the remediation branch.
- [ ] GitHub Actions completed with steps on the exact remediation head.
- [ ] OpenCode CLI discovery and disposable permission probes executed.

Do not mark the remaining runtime and CI items complete until their exact evidence is available.


## Follow-up validator repair — 2026-11-14

A subsequent inspection found that the first version of `docs/scripts/check-agent-instructions.mjs` on this remediation branch had a truncated `globMatches()` declaration. The repository checker therefore could not parse, despite the earlier independent permission simulation. This defect is corrected in the follow-up commit by replacing the checker with a clean implementation and adding matcher, policy, inventory and script-wiring checks.

### Follow-up source-level verification

- The rewritten validator passes a V8 syntax-compilation check after isolating its ESM entry-point imports.
- The actual matcher implementation passes **9/9** extracted regression cases, including cross-slash wildcards, one-character wildcards and regex metacharacter escaping.
- Independent parsing of the current 16 profile frontmatters matches **31/31** targeted effective permission expectations.
- Nested secret-file and environment-example permissions match **48/48** checks (three paths across 16 profiles).
- The seven review-only profiles have no edit-allow rules; all 15 subagents deny recursive delegation; the coordinator's child allow-list matches all 15 subagents.

These are source-level checks performed through the connected tooling. They are **not** execution of `pnpm check:agent-instructions`, `pnpm check:docs`, `pnpm verify`, or OpenCode's runtime permission engine.

### Remaining blockers

- The prior CI run `43531276100` targeted the previous PR head, not the follow-up validator commit. Its jobs failed before runner allocation with zero steps. No CI result exists for the current follow-up head.
- The repository owner must resolve the hosted-runner allocation blocker, then run CI against the exact current PR head.
- Local Node/pnpm execution and disposable OpenCode discovery/allow/ask/deny probes remain required.
- `master` branch protection and required checks remain disabled according to the last GitHub branch metadata read. The connected GitHub actions expose read-only access to branch-protection/ruleset endpoints, so this session cannot enable repository settings.

The PR must remain draft until these external checks are completed.
