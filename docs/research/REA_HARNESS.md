# REA harness — Faltu agent integration

**Status:** Partial  
**Updated:** 2026-11-21  
**Source:** [morluto/rea](https://github.com/morluto/rea), MIT license; npm package `rea-agents@6.10.1`.

## What is configured

- Root [`.mcp.json`](../../.mcp.json) preserves the existing Chrome DevTools configuration but deliberately **does not auto-register REA**. Some MCP clients launch every project-registered server, so an always-on REA entry would violate the investigation opt-in policy.
- Root [`opencode.json`](../../opencode.json) declares the same pinned REA server but **disabled by default**. Enable `mcp.rea.enabled` only for a dedicated, authorized REA investigation; disable again afterwards. This avoids loading a large tool catalog into every everyday coding session.
- No REA source files are copied into Faltu. No production package, workspace, CI task or lockfile is changed. REA runs as **developer tooling**, not an application dependency.
- These are repository configurations, **not proof of installation on a developer machine, MCP startup, analysis execution or passing tests**. The MCP server is launched locally by a compatible agent.

## Local setup and compatibility

REA 6.10.1 declares Node.js `^22.23.4 || ^24.22.1 || >=26.12.1`. Faltu's own root package currently permits `>=24.3.0`, which is **not sufficient by itself** for this REA version. In particular, Node 26.7.0 would not satisfy REA 6.10.1. Check `node --version` and use a REA-supported runtime before starting the MCP server. Do not alter Faltu's Node policy to hide this incompatibility.

To install the official REA package and its agent workflow instructions on **your machine**, first review [REA's installation guide](https://github.com/morluto/rea/blob/main/docs/getting-started/installation.md). From a trusted directory **outside the Faltu npm workspace**, run:

```bash
npx rea-agents@6.10.1 setup
```

Select only the agent clients you actually use, inspect the planned files, and approve the changes. The upstream installer makes backups of agent configuration; restart the selected client after setup. For OpenCode, a safe read-only preview is `npx rea-agents@6.10.1 setup --client opencode --dry-run`. Avoid overwriting a preexisting `rea` registration without inspecting it. The setup may register user-wide agent configuration; repository config alone does not guarantee it will be honored.

For clients that use `.mcp.json`, there is no portable disabled-by-default property. After authorization and checking the Node engine, the investigator may **temporarily** add this entry under `mcpServers` in a local, uncommitted configuration, then remove it when the investigation ends:

```json
"rea": {
  "command": "npx",
  "args": ["-y", "rea-agents@6.10.1", "mcp"]
}
```

Do not replace the existing Chrome DevTools entry. Never commit a project-wide REA auto-start setting as a workaround. On some setups, npm workspace resolution can block an npx-launched MCP server; use the reviewed upstream local/global launcher after explicit approval. Do not mark integration working without an MCP handshake and at least one supported, authorized test target.

## Before enabling the harness

1. Confirm the coding agent reads the intended project configuration. `opencode.json` declares REA **disabled** and `.mcp.json` intentionally has **no REA registration**. Verify both states before the investigation, then enable one explicitly approved client only.
2. Run `node --version` in the **same shell/environment the agent uses**. REA's engine range must be satisfied; Faltu's looser Node engine range is not sufficient evidence.
3. Review the package source, license, npm publisher and requested local permissions before the first installation or update. Pin changes in a separate PR; do not use a floating `@latest` launcher in committed agent configuration.
4. Inspect existing global/user REA registrations before running setup. If a project and user registration both appear, resolve conflicts explicitly rather than enabling duplicate MCP servers.
5. Keep target artifacts, runtime logs, extracted assets, personal data and any tool-generated output outside Git tracking. Never commit third-party APKs, recovered code, credentials, unredacted screenshots or customer data.

**Smallest useful smoke test:** after local setup and client restart, record the Node version, REA package version, client/tool discovery result and one permitted *owned* JavaScript test artifact's evidence output. A configured JSON entry alone is **not** an installation or working MCP connection.

## REA workflow for Swiggy comparisons

1. **Scope & permission:** specify target app/web surface, installed version, date, legitimate access and intended question. Public sources and consented app artifacts only. Do not bypass login, DRM, protections or access controls; do not intercept private traffic or extract credentials, personal data, signing keys or proprietary code.
2. **Observe:** first use public UI, official documentation and permitted runtime/screenshots. Use REA for a concrete unresolved question only when supported and authorized. Do not call a hypothesized internal mechanism a fact.
3. **Record evidence:** add target/version/date, artifact or URL, reproducible steps, screenshot or hash, tool result/Evidence ID where available, and observed behavior. Distinguish **Observed**, **Publicly documented**, **Inferred** and **Unknown**. Redact identifiers and secrets.
4. **Compare with Faltu:** verify current Faltu implementation from source/tests/recorded runtime at the exact revision. Use the existing [Swiggy evidence register](swiggy-ecosystem/README.md), [gap matrix](swiggy-ecosystem/FALTU_GAP_MATRIX.md) and [implementation status](../IMPLEMENTATION_STATUS.md). Restrict proposals to grocery/quick commerce and restaurant delivery.
5. **Decide and delegate:** product architect recommends **Adopt / Small test / Ignore**, with expected impact, cost, risk and KPI. REA researcher reports evidence; domain/mobile/web engineers implement bounded changes; QA/security validate; DevOps handles rollout. Respect `AGENTS.md` domain ownership and avoid conflicting concurrent edits.
6. **Verify and report:** attach tests, diff, manual acceptance or CI/device evidence, commands and exit codes; do not claim REA, physical-device checks or test runs occurred unless independently observed.

## Acceptance checklist

- Both repository JSON configurations parse; the pre-existing Chrome DevTools MCP entry remains unchanged.
- REA is version-pinned and default-off in OpenCode; the shared project MCP config contains no REA auto-start entry. The manual opt-in example is version-pinned.
- REA's Node compatibility is checked on the actual developer machine.
- MCP connection and tool discovery are verified in the intended agent client.
- One *owned* test artifact is analyzed with a recorded evidence result before any third-party app analysis.
- No Faltu production dependency, secret, local APK or analysis output is committed.

## Limits

This integration does **not** grant ChatGPT access to a local Android device, install REA into a running agent, or authorize analysis of Swiggy's non-public systems. Re-run access, permission and evidence checks for each target.
