# Security Remediation Execution — 16 November 2026

**Repository:** `mbaliram00-wq/faltu-project` (private)
**Working branch:** `security/hardening-2026-11-16`
**Base:** `master` at `821450aee4172e3632481516a6185d3270388ef6`
**Execution state:** code and workflow changes pushed to the working branch; exact-head CI and GitHub administrative settings remain unverified.

## Phase results

| Phase | Implemented on branch | Remaining acceptance |
| --- | --- | --- |
| 1. Dangerous development exposure | Compose dev-login defaults off; all published local service ports bind loopback; token mint script requires explicit local-only opt-in; dev secrets no longer silently default in Compose. | Confirm the operator's `.env` is local-only; never expose this Compose topology to the internet. |
| 2. GitHub branch controls | CODEOWNERS and PR security checklist committed; workflows define required quality/security jobs. | `master.protected=false`; owner must configure branch protection/required checks in GitHub Settings. |
| 3. Production configuration | Runtime validation checks explicit DB URL, DB TLS mode, unique database/OTP/webhook/Razorpay secrets, Redis TLS/password, non-loopback hosts, HTTPS API/CORS, and explicit dev-login disablement. | Deployment owner must inject actual managed credentials and prove target Postgres/Redis supports TLS. No production environment was inspected. |
| 4. CI and security automation | Full-SHA pinned actions; frozen lockfile added to E2E install; production audit, dependency-review, Gitleaks, Trivy and CycloneDX workflow committed; Dependabot scheduled. | CI runner had earlier zero-step failures. New branch workflow must execute and logs must be checked. CodeQL requires `ENABLE_CODEQL=true` and private-repo entitlement. |
| 5. Backend authorization | Corrected outdated authorization docs to match active DB-backed inventory and supplier store scope; retained regression test coverage for order, payment, inventory, supplier, dispatch, payout and WS tenant paths. | Full mounted-route × role × resource review and live cross-account integration tests still require successful exact-head CI / staging. |
| 6. Release artifact hardening | Backend Dockerfiles run as unprivileged `node`; `.dockerignore` excludes env files, infra secrets, credentials and private keys; action versions pinned. | Trivy and Docker build jobs not yet verified on this branch; add image signing/provenance before scale. |
| 7. Security regression verification | Production env tests added for safe config, weak DB password, plaintext Redis, weak secrets, missing DB TLS and insecure CORS. | No local checkout/runtime was available in this GitHub connector session; tests, typecheck, builds, integration and physical-device checks have not been executed here. |

## Source-level review notes

- Stage 1 API access credentials are opaque random session tokens resolved through Redis; they are **not JWTs**. `OTP_HMAC_SECRET` is the keyed HMAC-SHA256 OTP digest secret, not a session-token signing key.
- `packages/modules/inventory/src/routes.ts` already calls database-backed `canManageStore` for inventory reads and writes. `packages/modules/inventory/src/access.test.ts` covers partner ownership and active manager/supplier Staff mapping. Earlier docs claiming any authenticated JWT could read inventory were stale and have been corrected.
- `packages/modules/supplier/src/routes.ts` already requires store-scoped entitlements for replenishment and receipt operations. The receipt path resolves the persisted target store before authorization. Earlier docs claiming this was only JWT-protected were stale and have been corrected.
- Payout creation is admin-only, and the service currently blocks live PSP execution until beneficiary destination verification. The remaining caller-supplied `accountSnapshot` risk is still an explicit production payout blocker.
- Existing authorization regression files include order secure-access tests, refund-case attribution tests, inventory access tests, supplier receipt idempotency, dispatch target-store and escalation scope, payout settlement, notification token ownership, and WebSocket authorization.

## Commits on remediation branch

- `b656d70bdeb2ecf099ae905c731c4d3faf8c3d8f` — production environment and local Compose hardening.
- `4bddef7d47c13f6d87ad2d985d7def8d649879ff` — CI action pinning, security workflows, Dependabot, CODEOWNERS and PR checklist.
- `ec311db2e31cc4adce357c88ba19bb8b2be4eb2e` — fix env validation boundary; DB TLS/secret-diversity checks; protect local token mint; Docker context and Compose port hardening.

## Outstanding P0/P1 release blockers

1. GitHub branch protection and required checks have not been enabled. GitHub reported `master.protected=false` at audit time.
2. Latest main/mobile Actions runs at audit time failed before step execution; new branch run evidence is required.
3. Production deployment credentials, TLS, network exposure, secret manager and reverse proxy were not accessible to this audit.
4. Live PSP payouts must remain disabled until verified beneficiary mapping is enforced server-side.
5. No dynamic penetration test, staging attack simulation, local test suite, emulator or physical-device security run was performed in this session.

## Owner acceptance checklist

- [ ] Configure and verify GitHub branch protection without making the repository public.
- [ ] Enable private vulnerability reporting, secret scanning/push protection and CodeQL where eligible.
- [ ] Run all branch workflows and review actual logs/step results; resolve failures.
- [ ] Provision production Postgres TLS, Redis TLS, secrets manager values and edge HTTPS; verify startup on staging.
- [ ] Rotate any credential found in Git history or provider consoles; source removal alone does not invalidate it.
- [ ] Complete staging authorization and abuse tests and review payout beneficiary binding.
- [ ] Approve a separate release PR after all required gates pass.
