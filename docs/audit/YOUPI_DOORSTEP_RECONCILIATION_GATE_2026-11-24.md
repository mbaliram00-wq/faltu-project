# YouPI doorstep QR and bank reconciliation release gate

Date: 2026-11-24. Source inspection only; runtime unverified.

## Upstream evidence
- YouPI PG main revision [405327c](https://github.com/youpi-pg/YouPI-PG/tree/405327c27d78ae9d0dccdb1e2d2426cefc359477).
- [Merchant integration](https://github.com/youpi-pg/YouPI-PG/blob/405327c27d78ae9d0dccdb1e2d2426cefc359477/docs/MERCHANT_INTEGRATION.md): hosted checkout; observer success is not settlement; RECONCILED depends on admin CSV import; no bank API or scheduled pull.
- [OpenAPI](https://github.com/youpi-pg/YouPI-PG/blob/405327c27d78ae9d0dccdb1e2d2426cefc359477/openapi.yaml): create payment, read status, cancel checkout. Hosted QR does not establish an approved receiving account.
- Upstream README describes experimental research software; signed notifications and screenshots are not bank-credit evidence.

## Implemented safety boundary
- Prepaid YouPI checkout rejects COD obligations, including pending replay and revalidation after provider I/O.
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
