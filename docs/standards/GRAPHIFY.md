**Status:** Partial
**Last Updated:** 2026-11-22

# Graphify — optional local codebase analysis for Faltu

Graphify is a **developer-only tool**, not a production service or runtime dependency. The repository includes the official project-scoped OpenCode `graphify` skill and its references. Its Python CLI must be installed separately on each developer workstation.

- **Source:** [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify), upstream commit `3671f31124fdb1de4ec4e485b1bcd7059726a5f3`, branch `v8` (inspected 2026-11-22).
- **CLI:** official PyPI name `graphifyy` (double `y`), pinned to `0.9.115` to match that source tree.
- **Skill files:** [`.opencode/skills/graphify/SKILL.md`](../../.opencode/skills/graphify/SKILL.md), `references/`, and upstream `LICENSE` / `NOTICE`.
- **Required:** Python 3.11.5–3.14 and `uv`; `uv` can manage its own Python.
- **Ownership:** developer tooling only. No changes to the backend modular monolith, Prisma schema, API routes, pnpm dependencies, OpenCode agent profiles or permission boundaries.

## Install the CLI on Ubuntu / local development workstation

From the Faltu repository root:

```bash
uv --version
bash scripts/install-graphify.sh
graphify --version
```

If `uv` is not available, follow the [official uv installation instructions](https://docs.astral.sh/uv/getting-started/installation/) first. The helper does not curl or run a remote shell installer, and it does not modify `AGENTS.md` or create Graphify hooks/MCP servers.

The committed OpenCode skill is already in the correct project location, so **do not run** `graphify install --project` merely to set it up; doing so may overwrite tracked files or introduce additional integration changes. Follow a separate reviewed upgrade PR when updating it.

## Use in OpenCode

Explicitly invoke `/graphify packages/modules/order` for a focused source tree, or `/graphify .` when a full-repository graph is justified. Query a generated graph with `graphify query "order state transitions"`, `graphify explain "Order"`, and path queries documented in the skill.

Graphify output defaults to `graphify-out/`, which is ignored by Git. Do not commit graph JSON, reports, source excerpts, temporary data, or credentials.

## Security and cost

- Faltu is a private repository. Do not scan `.env`, `infra/secrets/`, private documents, local uploads, access tokens, customer PII or working databases.
- Code AST analysis is local. Semantic processing of docs/media can involve an AI assistant or configured remote model; **do not enable external services, submit private contents to Graphify Cloud, or configure model/API keys for this workflow without explicit approval**.
- Never enable Graphify hooks, persistent watchers, MCP connectivity or automatic whole-repository scans by default. Graphify's upstream skill instructions are subordinate to Faltu's root `AGENTS.md` and existing OpenCode permission rules.
- Prefer normal code search for a one-off question. Use Graphify only for cross-file architecture, dependency and impact analysis where graph traversal materially helps.
- This GitHub change only stages the skill; it does **not** establish a successful local CLI install, actual graph build, OpenCode discovery, test pass or device verification.

## Verification on a developer workstation

After merge/pull, run `bash scripts/install-graphify.sh`, verify `graphify --version`, confirm the skill is visible in OpenCode, then try an explicitly authorized small code-only graph before scanning the whole monorepo. Record the CLI version, input scope, generated file paths and any network use.
