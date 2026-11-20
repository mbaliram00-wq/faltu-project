# Faltu Authentication — Release Readiness

**Review date:** 2026-11-20  
**Inspected master:** `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7`  
**Decision:** **Not production-ready as a whole.** Treat the test results and status below as the current release position. Earlier dated test tables in this file are historical evidence only and must not be interpreted as current-head verification.

## 1. Current source position

| Surface | Source-level position | Release decision |
|---|---|---|
| Buyer/partner OTP | Opaque Redis-backed sessions, atomic OTP consumption, refresh rotation and database-backed role checks are present. | Conditional only. Verify real SMS delivery/provider failure, spend controls, cookie CSRF and exact-head tests. |
| Staff/store authorization | Current account checks require active Staff mappings for store-scoped roles and current outlet ownership for partners. | Do not treat seed data as trusted production provisioning. Verify role/resource denial paths. |
| Rider authentication | Phone OTP and a rider role do not establish identity or work eligibility. A complete persisted approval lifecycle and dispatch gate are not present. | Dispatch launch blocked by [#98](https://github.com/mbaliram00-wq/faltu-project/issues/98). |
| Rider identity evidence | There is no approved private KYC evidence workflow. | Collection blocked by [#99](https://github.com/mbaliram00-wq/faltu-project/issues/99). |
| Financial operations | Payout creation is ledger-only. Unverified provider fund-account identifiers are rejected; live PSP payout execution is disabled. | Live payouts blocked by [#31](https://github.com/mbaliram00-wq/faltu-project/issues/31). |
| Privileged administration | Complete backend-enforced step-up/MFA and trusted operational provisioning are not established. | Keep high-impact actions restricted until reviewed and tested. |

## 2. Authentication changes since the historical October report

PR [#276](https://github.com/mbaliram00-wq/faltu-project/pull/276) is merged (2026-11-17). It hardens cookie-CSRF source classification, compares the session role with the current database role, binds refresh credentials to the issuance role and rejects legacy/mismatched role-less refresh records.

The follow-up [PR #277](https://github.com/mbaliram00-wq/faltu-project/pull/277) for outlet switching after refresh rotation is still a draft. Its tests are authored but unverified. Do not describe the follow-up as shipped until it is merged and tested.

## 3. Current verification evidence

On 2026-11-20, the latest inspected retry attempts for PR #283 were accepted by GitHub but terminated without recorded workflow steps:

- CI [run #44519389320](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389320): gate, integration, Docker and aggregate jobs have empty step lists.
- Mobile CI [run #44519389435](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389435): mobile typecheck/test and Android build jobs have empty step lists.
- Security [run #44519389353](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389353): dependency review, dependency audit, secret-history scan and container scan have empty step lists.
- Representative job-log retrieval returns `BlobNotFound`.

No project commands are evidenced as executed by these retry attempts. These results are neither passing tests nor evidence of a code regression. Do not merge or release based on these workflow conclusions.

GitHub reports `master.protected = false`. The owner must resolve [#54](https://github.com/mbaliram00-wq/faltu-project) by checking repository Actions policy, hosted-runner entitlement/availability and billing/spending limits, then run a minimal workflow and the full exact-head gates. Protect master under [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) after confirming the actual required-check context names.

## 4. Required release gates

1. **CI and governance:** restore runner-backed CI; require PR review and verified checks on protected master. Do not weaken workflows to manufacture green status.
2. **OTP:** verify the production provider, OTP delivery, failure handling, rate/spend limits and alerting in a controlled test environment.
3. **Session behavior:** run current-head unit/integration tests for OTP replay, refresh rotation, role changes, logout/revocation and cookie CSRF. Merge #277 only after focused review and tests.
4. **Rider eligibility:** approve the policy, persist reviewer decisions, reconcile existing riders and test every server-side dispatch path before rollout.
5. **KYC privacy:** approve data minimization and retention, then implement and test private evidence storage before collecting documents.
6. **Money movement:** retain ledger-only payout behavior until a verified beneficiary lifecycle, finance approval and PSP sandbox reconciliation are complete.
7. **Client verification:** test browser cookie behavior and native secure-session restore/account switching on supported devices, including low-end Android and process restart.

## 5. Release decision

- **Buyer/partner authentication:** source-level capability exists, but provider and exact-head execution evidence are incomplete. Do not represent as fully production-verified.
- **Staff/store operations:** database-backed entitlement checks exist; production provisioning and cross-role acceptance remain to be demonstrated.
- **Rider dispatch and KYC:** blocked pending policy, durable approval, private storage and verified tests.
- **Privileged administration and payouts:** blocked pending step-up controls and verified beneficiary ownership. Live PSP payout execution must remain disabled.
- **Overall:** **not production-ready** until the applicable gates above are satisfied.

