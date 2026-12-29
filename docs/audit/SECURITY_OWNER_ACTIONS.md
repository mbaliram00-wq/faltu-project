# Security owner actions — 2026-12-29

Sanitized. No secret values, production data or customer data are recorded here.

## #419 — Historical Gitleaks findings

The first PR #487 run with default detection enabled found 12 matches.
The project owner confirmed these test fixtures and a localhost example
were never live. Security review matched each occurrence to its original
commit, file, rule and line. Only those 12 fingerprints were added.
Directory scans can still flag examples in the current tree. Keep reviewing
such reports privately and verify that fresh occurrences still fail.

Earlier triage covered a different set of findings.
- 12 blobs from a committed local pnpm store at `f76837e0a` (removed in `a99471e41`, now gitignored). Earlier reports attributed these to third-party fixtures. Confirm provenance before closing this item.
- 2 reported synthetic supplier idempotency header values at `aec6253c` / `4b419934`.

The original allowlist-only configuration did not import the default rules. The correction uses only `[extend]` with `useDefault = true`. Keep the existing individual fingerprints under review. Require a synthetic positive and negative control with the pinned scanner and a redacted full-history rescan before closing #419.

Owner actions (required before public visibility):
1. Confirm none of the flagged values was ever a live account, PSP or cloud key.
2. Rotate anything that was ever real, even though it is removed from the tree.
3. Decide whether history cleanup (filter-repo) is required; no history rewrite has been performed.
4. Verify GitHub secret-scanning and push-protection state for the now-public repository (not verified in this cycle).

## #321 — Production dependency advisories

- CI `Production dependency audit` passes on master.
- Dependabot reports 7 moderate advisories on the default branch (see Security → Dependabot).
- Triage of individual advisories remains with the security owner; no code change in this cycle.
- `pnpm.overrides` already pins security-sensitive transitive versions (shell-quote, tar, cross-spawn, fast-uri, body-parser, effect, undici, source-map-js, react-native>ws).

## #154 — Branch protection

- `GET /branches/master/protection` returns HTTP 404: no protection configured.
- Enabling protection requires repository admin access; not actionable by this agent.
- Recommended (owner): require `CI`, `Security`, and the Docker Trivy gate; disable force-push and direct pushes to `master`.

## #423 — Android release signing

- Confirmed still present on master: all five apps' `release` build type sets `signingConfig signingConfigs.debug`.
- Blocked on owner-provided release keystore + secret handling + mobile-platform-engineer approval (approval-gated config).

## Workflow permission blocker (#436, #437)

PRs touching `.github/workflows/*` cannot be merged via the OAuth token (`workflow` scope missing):
```
HTTP 403: refusing to allow an OAuth App to create or update workflow
.github/workflows/... without `workflow` scope
```
Unblock with `gh auth refresh -s workflow` (interactive device flow) or merge in the GitHub UI. No gate was weakened.
