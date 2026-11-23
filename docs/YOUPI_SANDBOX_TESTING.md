# YouPI-PG sandbox test runbook

**Status:** Partial — YouPI sandbox adapter and advisory inbox committed; migrations, local tests, live checkout and device acceptance not yet verified

**Scope:** Local or isolated staging only. Do not use production customer money, bank
accounts, real merchant credentials, or real orders. This is not a live payment
acceptance approval.

## Prerequisites

1. Run the Faltu monolith, PostgreSQL and Redis using the existing repo setup.
2. Run a trusted local YouPI-PG instance in its own test environment. Verify
   its actual API contract and legal terms before connecting. The Faltu adapter
   assumes `POST /api/v1/payments` and a specific response format; do not
   assume compatibility without an integration test.
3. Use dummy/test-only YouPI merchant credentials. Never commit secrets.
4. Keep `NODE_ENV=development` or `test`. The backend refuses to start with
   YouPI enabled when `NODE_ENV=production`.

## Local environment (example only)

Set these values in an ignored local environment file or a secret manager:

```dotenv
NODE_ENV=development
YOUPI_SANDBOX_ENABLED=1
YOUPI_API_URL=http://127.0.0.1:6100
YOUPI_CHECKOUT_ORIGIN=http://127.0.0.1:7000
YOUPI_MERCHANT_ID=<test-merchant-id>
YOUPI_MERCHANT_API_KEY=<test-only-secret>
YOUPI_WEBHOOK_SECRET=<independent-random-test-secret>
YOUPI_RETURN_URL=http://localhost:5173/orders
```

The addresses are illustrative. Set them to the *actual* listening addresses
and origin of the isolated YouPI instance. The backend requires all six YouPI
settings when the flag is enabled. Never point this configuration at a public
YouPI instance without explicit authorization.

## Test execution

From the repository root, after installing dependencies with the pinned pnpm
version, run:

```sh
pnpm --filter @faltu/db postinstall # regenerate Prisma client for new inbox table
pnpm --filter @faltu/modules/payment test
pnpm --filter @faltu/modules/payment build
pnpm check:migration-chains
pnpm check:api-contract
pnpm check:monorepo
```

Apply the additive migration through the guarded `pnpm db:deploy` process
**only against an authorized disposable test database** before calling the
signed webhook. Do not manually run deployment commands against shared or
production databases and do not bypass the repository database guards.

Also run the repository's documented backend, buyer-web and CI validation
commands. The commands above are instructions, **not evidence of passing tests**.

Use a test buyer and a test-only order:

1. Start with COD checkout; verify the normal COD path still works.
2. Select prepaid in the development buyer web and create a YouPI test
   checkout. Verify the returned amount equals the authoritative order total,
   currency INR and checkout URL belongs to the allowlisted origin.
3. Retry the same checkout idempotency key; verify it does not create an
   additional internal payment or charge. Check the stored `Payment.youpiPaymentId`
   equals the gateway response session ID and remains the same after retry.
   Force a provider response with a different session ID: request must fail
   with `YOUPI_SESSION_CONFLICT` without returning its hosted checkout URL.
4. Deliver a valid, signed YouPI observer notification; verify the endpoint
   acknowledges it but **does not** mark the payment CONFIRMED, advance the
   order, decrement/release inventory or mark any refund complete.
5. Deliver an invalid signature, wrong order ID, wrong amount, wrong currency,
   expired timestamp and duplicate webhook. Verify rejection or safe replay,
   with no payment-state mutation.
6. Attempt direct payment confirmation and YouPI refund: both must fail closed.
7. With `YOUPI_SANDBOX_ENABLED=0`, verify both `/cart/quote` and
   `/cart/checkout` refuse PREPAID and an omitted paymentMethod with
   `ONLINE_PAYMENT_UNAVAILABLE`; direct `POST /orders` must also refuse them
   before creating an order or reserving stock. Verify COD remains usable on
   buyer-web and buyer-mobile (which intentionally disables UPI/card).
   Confirm COD buyer-web does not create a Payment row.
8. Verify `NODE_ENV=production` plus `YOUPI_SANDBOX_ENABLED=1` refuses
   startup. Never bypass this guard for testing.
9. With a disposable PostgreSQL database and active migrations applied, submit
   a signed YouPI event twice with the same delivery ID: first response 202 with
   `duplicate: false`, replay 202 with `duplicate: true`. Restart backend and
   repeat; deduplication must survive. Reusing the ID with a different *signed*
   body must return 409 and never overwrite the stored hash.
10. Simulate PostgreSQL failure during receipt insertion: the webhook must
    return a non-2xx response. Verify no payment, refund, order or stock
    mutation occurs on any callback, even RECONCILED.
11. Verify callback bodies over 16 KB are rejected at the route-specific JSON
    parser, before the application's general 7 MB parser.
12. Deliver a valid signed event whose `orderId` matches the internal payment
    but whose `paymentId` is not the persisted `Payment.youpiPaymentId`:
    expect 409 and no inbox row. Deliver one while `youpiPaymentId` is null:
    expect retryable 503; after the checkout response is durably linked, retry
    the same signed event and expect HTTP 202 without any financial transition.
13. Confirm the active `20261123020000_youpi_session_correlation` migration
    adds a unique nullable session ID and never alters historic Razorpay rows.
14. Make the YouPI API return malformed or over-16-KB checkout JSON: Faltu
    must reject it before parsing an unbounded response and must not expose a
    hosted payment URL. Repeat with an ordinary small valid JSON response.
15. Create a PENDING payment for a test order, then cancel or reprice the order
    before retrying its `Idempotency-Key`. The service must refuse to return
    another hosted checkout URL; the provider request count must not increase.
16. Test an in-flight checkout where YouPI returns *after* the order was
    cancelled or repriced: Faltu must persist the session correlation but
    reject the checkout with 409 and never return a hosted URL or advance the
    order. An absent `getOrder` dependency must return
    `503 ORDER_LOOKUP_UNAVAILABLE` before any payment DB insert or PSP request.
    Amounts above PostgreSQL Int32 paisa range must fail with HTTP 400.
17. In isolated non-production legacy-compatibility tests, an authenticated
    historical Razorpay capture may use the provider-scoped reconciliation
    path. Unauthenticated or direct customer confirmation must be rejected.
    Production's retired `/payments/webhook` endpoint remains disabled.
18. Between the initial checkout ownership/amount lookup and the second
    pre-insert lookup, simulate an order disappearing, transferring to another
    buyer, changing its total, or being cancelled. Assert HTTP 404/403/409/409
    respectively, with **zero** internal Payment inserts and **zero** YouPI
    create-session calls. This pre-write guard complements (but does not replace)
    the post-provider check against an in-flight order cancellation or reprice.
19. Inject a deliberately miswired order lookup that returns an **order ID
    different from the requested `orderId`**, while keeping the buyer,
    amount and status identical. The first read must fail closed with 404
    without a payment row or provider request. Repeat with the wrong ID on
    only the pre-insert read (no write) and only the post-provider read:
    a gateway session may be durably linked but the URL must not be returned,
    nor payment confirmed or inventory touched. This tests order identity,
    not merely equality of buyer and amount.

## New checkout gateway replacement boundary

The new-payment service creates **YouPI-only** checkout sessions and does not
create or recover new Razorpay orders. The HTTP checkout response contains
`youpi`, never a newly created `razorpay` session. Requests naming
`razorpay`, `mock`, or another provider are rejected before a payment row
is created. Existing Razorpay columns, transaction history, refund ledgers,
provider interfaces and compatibility tests are intentionally retained:
deleting them would orphan historical financial obligations.

This is **not** full production migration. The production flag still disables
YouPI because the repo has no independently authenticated bank settlement,
approved refund execution, end-to-end verified durable inbox deployment, or
verified gateway license.
A successful YouPI checkout or signed notification does not authorize
order fulfillment. COD is the only currently permitted production tender.
Do not remove the production guard or set a customer-facing live UPI flag.

## Gateway contract and signed delivery checks

Verified against public upstream documentation on **2026-11-22**:
[YouPI README](https://github.com/youpi-pg/YouPI-PG/blob/main/README.md),
[merchant integration guide](https://github.com/youpi-pg/YouPI-PG/blob/main/docs/MERCHANT_INTEGRATION.md).
Upstream documentation is not live execution evidence and does not certify the
payment service. Pin the actual YouPI commit SHA in test evidence.

- Checkout creation accepts the documented INR rupee string response and, when
  present, the exact integer `amountPaise`. Disagreeing representations fail.
- The returned checkout URL must have the configured HTTPS/loopback origin and
  the `/checkout/<paymentId>` path for the actual created provider session.
- Signed notifications: verify `X-Gateway-Signature` over the exact raw body.
  When `X-Gateway-Signature-V2` is present, also require and verify
  `X-Gateway-Timestamp` and `X-Gateway-Delivery-Id` and compare signed
  event/timestamp/delivery ID to the corresponding headers. An invalid V2
  signature must not fall back to legacy verification.
- The 2-hour signature-freshness allowance accommodates upstream retries.
  Signed callbacks are persisted to the additive `YoupiWebhookDelivery` table
  in PostgreSQL before HTTP 202 is returned. Valid V2 deliveries dedupe by
  their stable signed delivery ID; legacy V1 events without IDs dedupe by the
  SHA-256 hash of the exact signed body. A reused ID with a different body
  returns 409. Only the hash and minimal correlation are stored, never raw
  banking or UTR data. Failed DB writes are not acknowledged, so the gateway
  can retry. No event from this inbox grants payment authority.
- Historical Razorpay refunds must not be marked PROCESSED while its live
  refund executor is disconnected. Use an authorized manual reconciliation
  workflow outside this sandbox; no automatic customer refund is available.

## Acceptance evidence to capture

Record git SHA, pnpm/node versions, YouPI revision, isolated URLs (no secrets),
test commands, exit codes, backend and web logs with PII redacted, test payment
IDs, expected vs observed outcomes, and screenshots. Android physical-device
UAT is separate and not covered by buyer-web sandbox tests.

## Stop conditions

Stop immediately if a test webhook confirms an order, inventory changes without
an independently verified payment, a refund is reported as paid without an
actual transfer, or a production credential/account is involved. Do not merge
the draft PR until backend order-level prepaid gates and Android checkout are
verified and CI is green.
