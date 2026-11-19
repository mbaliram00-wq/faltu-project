# Rider operational readiness reconciliation — 19 November 2026

**Status:** Partial — this document reconciles the current source and open release gates. Several server/client mechanisms exist, but runner-backed CI, Android field verification and required Legal/Operations/Finance/provider approvals are outstanding. Do not treat the rider application as production-ready.

## Scope and evidence rules

Faltu rider scope is restaurant food delivery and grocery / quick commerce. This review covers `apps/delivery-mobile`, `apps/delivery-app`, dispatch/order/proof/payout modules, store handover surfaces and the current integration/device test inventory.

Evidence is separated into:
- **Implemented in source:** current code, mounted routes, current tests and merged PRs.
- **Authored but unverified:** tests or field protocols that exist but have not executed on the relevant current head/device.
- **Blocked by policy/provider:** work that must not be guessed, enabled or represented as implemented.
- **Unknown:** field behavior that requires measurement.

No private Swiggy internals are inferred. Public competitor patterns inform UX only.

## Eight-phase status

| Phase | Current source status | Remaining acceptance evidence |
|---|---|---|
| P1 — Food/grocery rider E2E | J1 food and J2 grocery end-to-end journeys, J4 proof gate, J5 keyed COD replay, J8 default-off photo-proof fallback, and rider failure/return journeys J10/J11 exist in `apps/backend/monolith/src/journeys.integration.test.ts`. J10/J11 were merged in PR #182. These are authored integration journeys, not proof of a current-head pass. | Run guarded PostgreSQL/Redis integration and full exact-head CI; extend/execute expiry, reassignment, offline/process-death, COD and cross-role authorization on both food and grocery. Maestro offer path needs a valid PACKED fixture. |
| P2 — Photo proof | OTP path and private order-scoped photo upload/read path exist. Proof validation tests cover canonical image bytes, wrong-order evidence and OTP requirements for COD. J8 covers grocery photo-evidence storage and default-off proof policy with OTP fallback. | Physical Android capture, camera permission denial/revocation, upload timeout/retry, process death, evidence readback and order-bound authorization. Keep `photo_delivery_proof` OFF until all tests and rollback process pass. |
| P3 — Masked customer contact | Not implemented. Rider UI intentionally leaves contact unavailable; order payload does not expose buyer phone. | Select a voice-relay provider and obtain credentials; design expiring sessions, assigned-rider authorization, rate limits, metadata-only audit, call failure UX and privacy review. Do not add raw phone fallback. |
| P4 — Localization | EN/HI rider dictionaries, localized error/recovery copy, shared status labels, dictionary key parity and interpolation tests exist. PR #282 adds EN/HI “Settled” earnings copy. | Device TalkBack/language/contrast/text-scaling review. Bhojpuri remains disabled until native-speaker glossary and safety/cash wording review. |
| P5 — KYC/eligibility | No durable rider application/reviewer model or server-side dispatch eligibility gate. Issue #98 remains open. Public image boundary hardening is merged (#152) but is not a KYC evidence store; issue #99 remains open. | Legal/Operations approve minimum data categories, reviewer roles, purpose/retention, privacy controls, existing-rider reconciliation and active-assignment rollout. Then design private storage/ACL/encryption/audit and enforce one server-side eligibility policy at every dispatch entry point. Do not infer approval from role/OTP and do not collect raw Aadhaar by assumption. |
| P6 — Shifts/attendance | `apps/delivery-app/src/shift-attendance.ts` provides policy-neutral timestamp/window and single-session primitives with unit tests. No durable roster, attendance API or rider attendance UI is implemented. | Operations/legal define scheduling, geo-attendance accuracy/radius, grace, leave/training, correction/dispute, privacy and timezone rules before persistence or pay integration. Keep availability separate from paid attendance. |
| P7 — GPS/offline/low-end Android | Source includes foreground/background location, capture timestamp/accuracy, stale/future sample validation, redacted GPS diagnostics, active-order restoration and bounded non-terminal action retry. A field protocol exists in `docs/audit/rider-gps-reliability-phase7-2026-11-01.md`. | Measure GPS quality, reconnect convergence, process death, battery, data use, memory, thermal and frame time on representative low-end Android devices and Bihar networks. No current measurements are claimed. |
| P8 — Earnings/payout reconciliation | The unapproved fixed ₹25 rider accrual was removed in merged PR #212. Weekly settlement fails before any rider or partner settlement writes with `409 RIDER_RATE_CARD_NOT_CONFIGURED` if delivered rider work exists and no approved rate card is configured. COD ledger/idempotency and settlement summary surfaces exist. | Finance/Operations approve a versioned rate card with effective dates and rules; snapshot immutable calculation inputs; reconcile existing READY/PAYOUT_CREATED records; verify COD netting, adjustments, payout/provider confirmation, failure/reversal states and bank beneficiary controls. Do not invent a rate. |

## Cross-phase controls already in source

### Pickup handover

Short-lived, single-use handover issuance and rider code input exist across restaurant and grocery store workflows. The `pickup_handover_verification` flag remains OFF until all partner/picker/rider device paths, integration tests and rollback process are proven.

### Delivery proof and cash

- OTP remains the safe default; server policy requires OTP for COD/high-value orders even when photo proof is enabled.
- Photo evidence is private and order-scoped; the public catalog image endpoint is not a KYC/proof shortcut.
- COD uses an idempotency key and durable server ledger/reconciliation. A rider must not repeat a cash collection after an ambiguous response without reconciliation.

### Navigation and safety

The rider app opens an installed maps app for a destination when actual address/coordinates exist. There is no native turn-by-turn route engine. Customer contact is intentionally unavailable until an authorized relay exists. SOS/support paths remain separate from a fake call-to-customer action.

## Current UI refinement

Draft PR [#282 — rider delivery partner cockpit UX](https://github.com/mbaliram00-wq/faltu-project/pull/282) refines:
- Home cockpit: server availability, socket/polling state, GPS confidence and exceptional operational state in one summary.
- Offers: actual server ETA/surge metrics grouped without inventing distance, rider pay or route geometry.
- Active delivery: keeps one existing destination card, phase-derived pickup/drop-off context and server ETA; avoids a duplicate summary card; preserves the bottom primary action.
- Earnings: explicit localized EN/HI “Settled” status distinct from pending/unavailable amounts.

The PR does not change backend/API/schema, feature flags, permissions or dependencies. It remains draft pending verification.

## CI and test execution blocker

Exact PR #282 head inspected: `064a9dffe03475e84eb4cc5a206ec6fb787bed21`.

- CI run [44437925506](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44437925506): Integration, Docker, Gate and required result failed; Expo Android skipped.
- Mobile CI run [44437925201](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44437925201): all returned app typecheck/test, Android build and Expo export jobs failed.
- Security run [44437925513](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44437925513): dependency review, production dependency audit, container scan/SBOM and secret-history scan failed; CodeQL skipped.
- Representative gate job `135271336691`, integration job `135271336377`, delivery Android build job `135271335137`, delivery typecheck/test job `135271335239` and production dependency audit job `135271336807` all returned empty step arrays. No project command execution is evidenced.

This is consistent with open issue #54 (Actions runner allocation). It is not a source-level test failure and is not a pass. Do not weaken CI, mark zero-step jobs successful or merge on the basis of workflow status alone. The repository owner must inspect repository/account Actions policy, hosted-runner availability/entitlement, billing/spending limits and scheduling.

## Required local verification once a runner/workstation is available

```bash
pnpm --filter @faltu/delivery-app build
pnpm --filter @faltu/delivery-app test
pnpm --filter @faltu/delivery-mobile build
pnpm --filter @faltu/delivery-mobile test
pnpm test:integration
pnpm verify
```

Integration tests require the documented dedicated disposable `TEST_DATABASE_URL` and isolated Redis. Then run `smoke.yaml`, `p0-regression.yaml`, `persistence.yaml` and a valid seeded offer journey with Maestro. Complete Android 16 testing on a representative low-end device and the rider's target physical device, including camera permission, app process death, mobile network loss/reconnect, TalkBack, Hindi text expansion, battery, thermal and frame-time measurements.

## Release decision

**NO-GO for full rider production rollout** until:
1. Issue #54 is resolved and exact-head CI, tests and builds execute successfully.
2. KYC eligibility and private evidence policies are approved and implemented before onboarding/dispatch rollout.
3. Approved rate card and payout reconciliation exist before rider settlement or transfer.
4. Masked contact is either implemented with provider/security review or remains explicitly unavailable.
5. Pickup/photo rollout flags remain OFF until end-to-end and device evidence plus rollback runbook pass.
6. GPS, offline, accessibility and proof flows pass on real Android devices and representative networks.

Do not close issues #98, #99 or #101 based on this reconciliation; they remain approval/implementation gates.
