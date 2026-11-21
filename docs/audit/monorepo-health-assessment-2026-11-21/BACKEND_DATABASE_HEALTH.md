# Backend and Database Health

## Backend design

- Framework: Express modular monolith plus separate WebSocket gateway.
- API surface: 217 OpenAPI paths / 263 operations.
- Authentication: OTP/session-based auth with DPoP/cookie helpers, role and store-scoped access.
- Authorization: `requireAuth`, `requireRole`, `requireUnrestricted`, store-scoped checks, and policy enforcer.
- Error handling: shared `AppError` envelope and async handlers.
- Observability: Pino logger, metrics, ops dashboard, SLA breach alerts.

## Strengths

- Prisma/PostgreSQL durable truth.
- Order state machine lives in `packages/modules/order/src/state-machine.ts`.
- `Order.version` CAS is used for status transitions.
- Inventory uses conditional `updateMany` and soft stock holds.
- Payment supports idempotency keys, webhook HMAC, real Razorpay refund path, and ledger fallback.
- Outbound webhooks use PostgreSQL `FOR UPDATE SKIP LOCKED`, leases, and retries.
- Notification system includes preference center, device tokens, SETNX fan-out, and providers.
- Dispatch includes offer lifecycle, rider scoring, offline sweep, and stuck-order recovery.

## Database health

- 49 models, 89 indexes, 12 unique constraints, 31 migrations.
- `pnpm check:migration-chains` passed with 0 problems.
- Schema covers orders, payments, refunds, inventory, dispatch, support, returns, compliance, supplier, payouts, ads, moderation, and webhooks.
- Inventory stock slots and reservations are represented separately from catalog listings.

## Validation and concurrency

- Route params/body validation is used through `validate(...)` schemas.
- Order transitions are guarded by CAS/version.
- Inventory reservation uses conditional updates and holds.
- Webhook delivery uses database leases and concurrency-safe claims.
- Support refund authorization includes advisory locks and pending claims according to implementation status docs.

## Idempotency

- Shared Redis-backed idempotency KV with 24h TTL.
- Used by order creation, payment checkout, and inventory stock mutations.
- Payment webhook deduplication uses `ProcessedWebhook`.
- Cart idempotency is represented in the schema.

## Payment and refunds

- Mock PSP and real Razorpay paths exist.
- Refunds are keyed by PSP idempotency key.
- Refund ledger and support-gated refund authorization are implemented.
- Payouts remain ledger-only and do not execute live PSP transfers.

## Notifications

- Notification module is Prisma + WebSocket backed.
- Outbound providers: FCM, SMS/email webhooks, console fallback.
- Device token registry and preference center exist.
- SETNX idempotent fan-out uses 24h keys.

## Background jobs

- Order expiry sweep.
- Dispatch re-offer and offline delivery sweep.
- Webhook delivery worker.
- Payout scheduling.
- SLA sweep.
- These run in the monolith process; distributed worker isolation is not evident.

## Error handling and logging

- Shared `AppError` envelope and async handlers.
- Pino structured logger.
- Only a few intentional `console.log` usages exist in app code and seed scripts.
- Rate limiting uses Redis store with memory fallback.

## Gaps and risks

- `server.ts` is a 3,579-line composition root.
- Some route surfaces are mounted unconditionally even where features are partial.
- Integration tests were not run locally.
- Background jobs are in-process; restart and multi-replica behavior should be independently verified.
- `AUTH_DEV_LOGIN=1` is enabled locally.
- OpenAPI is missing two store support-case routes.

## Backend score: 75/100

## Database score: 80/100

Rationale: durable schema, indexes, migrations, and concurrency patterns are strong; verification and composition-root complexity reduce confidence.