# Phase 9 — COD tender provenance and restart-safe collection recovery

**Date:** 2026-11-01  
**Scope:** Rider COD tender capture, idempotent attempt recovery, and durable collection provenance.

## Verified baseline

- The API validator and OpenAPI already accepted optional `method: CASH | UPI`.
- The API client already sent that method, but the order route dropped it before calling the COD service.
- The repository ledger stored amount, actor and idempotency key only; it did not persist tender.
- Rider app idempotency keys lived only in a React ref. They were lost when Android killed the app.
- COD aggregate amounts were used for ambiguous-timeout inference. An aggregate increase could have come from another actor; it did not prove that a specific request key had committed.

## Changes

- Persist optional `CodCollection.method` as `CASH | UPI` for new records.
- New requests that omit method are recorded as `CASH`, matching the existing rider screen's cash-first behavior.
- Historical rows remain `NULL`/unknown. The migration does not invent their tender type.
- Same-key replay now requires the same amount and, where the historical row has a captured method, the same tender. A legacy NULL method is replayed as unknown without rewriting it.
- Add `GET /orders/:id/cod/collections/:key` (rider/ops) for exact receipt lookup. It returns amount, tender (nullable for legacy) and creation time; it never returns the idempotency key or actor identity.
- Rider app stores each pending tuple (key, amount, tender, creation time) before POST. Native Android/iOS uses Expo SecureStore; the browser preview falls back to localStorage. The collection is blocked if its storage write or read-back check fails.
- After a timeout or app restart, the client checks the exact key and verifies the returned amount and any known tender against the saved tuple before clearing it. A 404 causes a retry using the same immutable key/amount/tender. A missing, unavailable or mismatched receipt leaves the tuple locked; a mismatch explicitly directs the rider to operations. The client never generates a replacement key while an attempt is unresolved.
- The rider can select CASH or UPI. An unresolved attempt locks tender selection to its original method until the exact receipt has been resolved.
- The UI labels UPI as rider-reported only; it is not gateway/bank verification.

## Financial boundaries and non-goals

- CASH/UPI is a rider-entered tender type, not proof of cash physically handed to an operator or proof that a UPI transfer settled.
- There is still no cash-in-hand float ledger, store/ops cash handover, deposit receipt workflow, bank statement import, or maker-checker cash reconciliation. These remain a separate next phase.
- No changes to rider compensation or payout rates.
- No live PSP collection or disbursement integration.
- Do not backfill legacy tender types from order status or assumptions.

## Regression coverage

- COD service defaults omitted tender to CASH and forwards explicit UPI.
- Repository persists tender on new ledger rows.
- Same-key replays reject changed amount or changed known tender.
- Legacy NULL-tender row replay remains compatible and stays NULL.
- Integration J5 verifies UPI capture, exact receipt lookup, replay, and same-key tender conflict.
- Mobile attempt persistence is written before POST; native storage round-trip, targeted clearing, malformed/corrupt data and keychain write failure have dedicated tests. Exact-key recovery is covered by service/API and integration tests.

## Verification

- Changes are isolated on `feat/cod-tender-audit-phase9-2026-11-01`, based on `master`.
- GitHub connector can read/write source, but this environment cannot run pnpm/Vitest/Prisma migration commands.
- CI and the integration suite must verify the schema, migration, route, mobile build and tests. No test is claimed passing until the run completes.
- PR #80 and PR #81 have the independent 89.6% delivery-app coverage failure against the 90% floor. This phase does not lower the threshold or bundle that fix.
