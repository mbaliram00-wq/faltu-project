# YouPI doorstep QR and bank reconciliation release gate

Date: 2026-11-24. Source inspection only; runtime unverified.

## Upstream evidence
- YouPI PG main revision [405327c](https://github.com/youpi-pg/YouPI-PG/tree/405327c27d78ae9d0dccdb1e2d2426cefc359477).
- [Merchant integration](https://github.com/youpi-pg/YouPI-PG/blob/405327c27d78ae9d0dccdb1e2d2426cefc359477/docs/MERCHANT_INTEGRATION.md): hosted checkout; observer success is not settlement; RECONCILED depends on admin CSV import; no bank API or scheduled pull.
- [OpenAPI](https://github.com/youpi-pg/YouPI-PG/blob/405327c27d78ae9d0dccdb1e2d2426cefc359477/openapi.yaml): create payment, read status, cancel checkout. Hosted QR does not establish an approved receiving account.
- Upstream README describes experimental research software; signed notifications and screenshots are not bank-credit evidence.

## Implemented safety boundary
- Sandbox YouPI checkout requires explicit PREPAID tender at initial lookup, pre-insert, pending replay and post-provider revalidation; COD, absent and unsupported tenders are refused.
- Delivery collection route refuses new rider-reported UPI until an approved bank-credit mechanism exists. Exact historical UPI receipt recovery remains read-only; cash collection is unaffected.
- Rider and buyer UI describe the unavailable tender; unresolved transfers must be reconciled without charging again.
- No live payable QR is generated or displayed.

## Required implementation contract before a payable doorstep QR
1. Finance/Operations and bank/acquirer approve the receiving merchant account and settlement relationship. No arbitrary rider VPA or personal-account substitution. Use an opaque approved account identifier and server-owned recipient configuration.
2. Add a durable separate delivery-payment intent tied to order, assignment, remaining integer-paisa obligation, currency, recipient, immutable attempt key, expiry, provider session and audit trail. Do not reuse the prepaid Payment row for COD. Obtain schema review.
3. Atomically fence a COD obligation against new cash/UPI collections while a payable intent can still settle. Cancellation, expiry, late credit, lost responses and reissued QR require explicit recovery and reconciliation; never rely on local timer expiry alone.
4. Use the upstream hosted checkout session only after its amount, provider reference, trusted origin and approved recipient are bound. Buyer explicitly confirms amount. Never expose credentials.
5. Acquire independent official bank records through a bank-approved source. Match a unique credit reference, approved account, exact amount/currency and eligible time window to one intent; enforce durable uniqueness across orders. Ambiguous, duplicate, late, reversed or partial credits enter review, not PAID.
6. Commit bank evidence and exactly-once collection together under an order version/obligation fence using the existing ledger owner and injected composition boundary. YouPI webhook remains advisory.
7. Verify reversal/refund and recipient permissions. Test isolated PostgreSQL races, Redis outage, multiple replicas, restart, unauthorized access, expiry/cancellation, late credit, conflicting cash, QR spoofing and duplicate credit; then physical Android acceptance. No real-money tests without separate approval.

## Blockers
No approved receiving-account evidence, independent official bank feed/statement provenance contract, or approved settlement/refund policy supplied. No local runtime executor or independent specialist sign-off available in this session. Keep automated doorstep QR and real-money online checkout disabled. Not production acceptance.

## Execution contract — pending approvals (2026-11-24)

This is a proposed acceptance contract, not an implemented bank adapter or
approved accounting policy. Reviewed against Faltu master `047ffb02`, PR
#347 at `4030134`, and the pinned upstream merchant integration guide above.
Issue [#306](https://github.com/mbaliram00-wq/faltu-project/issues/306)
remains the commercial, licensing and compliance gate.

| Owner | Required input or implementation | Acceptance / refusal |
| --- | --- | --- |
| Product/Finance/Legal | Written commercial-use rights, merchant-of-record decision, approved beneficiary account and bank/acquirer agreement | No real-money rollout before independent sign-off |
| Payments/Finance | Official record source, authenticated acquisition/provenance, stable bank transaction identity, credit/debit direction, exact paisa and INR, value/booking dates, reversal linkage and evidence retention policy | A manually supplied UTR, screenshot, SMS, gateway signature or gateway-imported CSV alone never establishes credit |
| Payments + Backend/Data + Order Lifecycle | Schema-reviewed durable bank evidence and allocation, unique transaction identity scoped to approved account, transactionally fenced confirmation and durable downstream recovery through canonical order transitions | No second allocation; no order/inventory advance on ambiguous evidence or uncommitted ledger; crash replay does not double-confirm |
| Payments + Order Lifecycle + Dispatch | Separate doorstep intent and atomic fence covering cash collection, recipient, rider assignment and remaining obligation | Concurrent cash/UPI cannot collect the same obligation; local expiry is not proof that a remote session cannot settle |
| Payments + Support | Approved refund/reversal executor and ledger recovery, partial/refund cumulative limits, late credit and disputes | Provider request acceptance is not refund completion; preserve unresolved claims and historical Razorpay obligations |
| Security | Review exact pinned gateway API, mandatory V2 compatibility, key rotation, ingress limits, session URL validation, log redaction and tenant isolation | Do not weaken V1/V2 verification or trust unverified redirects; reject malformed/mismatched correlation; no live credentials in fixtures |
| Buyer Mobile/Web + Delivery Mobile | Existing capability-based checkout, offline/back/restart/retry and exact-key collection recovery; review accessibility and Hindi copy | No false paid state, no duplicate charge prompt, no QR or UPI tender when unavailable |
| QA + DevOps | Disposable PostgreSQL and Redis races, process restart/lost response, verified build, physical Android, rollback/backup and metrics | Independent exact-head evidence; no merge on no-step Actions or stale tests |

### Protocol and implementation decisions
- The pinned REST guide's create response includes exact decimal amount and
  status but omits currency. Therefore requiring a currency response field
  unconditionally would break the documented sandbox variant. Keep exact INR
  request, amount binding, and rejection of contradictory response fields;
  verify the actual gateway version and independently validate currency for
  future financial confirmation.
- PR #347 [b788d13](https://github.com/mbaliram00-wq/faltu-project/commit/b788d138d4fc180cc84e196044e49bc75895c966) requires explicit PREPAID for sandbox checkout at every existing tender guard. The mounted composition already supplies the tender; the lookup type remains optional for legacy refund-only paths, not as permission to start YouPI. The unit and isolated DB fixtures now declare the actual tender. Regression cases include missing/unsupported tender at initial lookup and COD/missing/unknown tender during pending replay and remote I/O ([bee5f32](https://github.com/mbaliram00-wq/faltu-project/commit/bee5f3271fbc147879164bc7831f655ebd70d736)). Tests authored, not run. No financial confirmation authority added.
- A hosted URL withheld after remote creation does not prove cancellation or
  release an obligation. Retain session correlation; investigate possible
  late credit before reissue or conversion to another tender.
- PR #347 commit [42bf506](https://github.com/mbaliram00-wq/faltu-project/commit/42bf506a37db3f315ec2fb45abbb8ef7e44e0a99)
  adds two regression cases: tender drift during a pending replay and after
  gateway I/O. Tests authored and source-read back only, not executed.

### Exact-head verification queue
Run in an isolated local worktree for the final PR head, with the supported
Node/pnpm versions from package.json. Record exact SHA, command, exit code,
test counts and sanitized artifact paths.

1. `pnpm install --frozen-lockfile`, then `pnpm build:packages`.
2. `pnpm --filter @faltu/modules/payment test` (includes adapter, checkout,
   session, inbox and HTTP route tests). `pnpm check:api-contract`.
3. `pnpm check:monorepo`, then `pnpm verify` (includes app build and TSX).
4. Follow `scripts/test-db-guard.ts` and the existing disposable database
   setup; run `ALLOW_DEMO_SEED=yes pnpm test:integration` only against the
   guard-approved, disposable test database. Never target live funds or data.
5. Independently exercise buyer and rider Android flows, web keyboard
   navigation, network interruption, process restart, disabled tender and
   exact-key receipt recovery. Verify no live payable QR and no simulated
   settlement; attach test artifacts.
6. Independently review and approve or reject each owner gate. Keep draft if
   anything is unverified. Track CI infrastructure separately from code.

No local runtime, bank authorization, commercial-use rights, independent
agent sign-off, settlement evidence or new schema approval was supplied in
this execution. No live payment/refund or production flags were changed.
