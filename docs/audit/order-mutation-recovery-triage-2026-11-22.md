# Add-items mutation recovery triage — 2026-11-22

**Status:** Partial — read-only diagnostic added to PR #284; PostgreSQL execution and reconciliation are pending.

## Why

The add-items saga has persisted `OrderMutationIdempotency` and a fenced `OrderMutationLease`. A failed process may leave an unfinished mutation, an inventory journal, or an uncertain payment sync. These cannot be safely repaired from an in-memory process or by creating a new idempotency key. A read-only aggregate gives operators early warning without disclosing order/buyer identities.

## Run only against an approved target

```bash
# Use an explicitly approved read replica or de-identified staging database.
# Never point this report at a primary production instance or paste a URI with credentials.
psql -X -v ON_ERROR_STOP=1 "$APPROVED_READONLY_DATABASE_URL" \
  -f scripts/analytics/order-mutation-recovery-readiness.sql
```

The query starts a `BEGIN READ ONLY` transaction, applies a 30-second statement timeout, and rolls back. It defaults to a 30-day mutation lookback and 5-minute stale threshold. It returns **aggregates only**: mutation counts by state, stale counts, missing/noncommitted stock journal candidates, and ages. It does not select order IDs, buyer IDs, addresses, rider IDs, payment details, raw locations, or error messages.

The file assumes PR #284's additive migration has been applied; it is not compatible with the current `master` schema until #284 is merged. Run on a sanitised database with the migration installed. The historical data and any source-specific row-level reconciliation must be reviewed under separate authorized access controls.

## Database outage during inventory reservation

If the PostgreSQL transaction fails ambiguously, `reserveLines` now checks the original `StockOperation` key for a committed journal. A confirmed matching journal replays success; if no committed journal can be proven and the error was not a deterministic zero-row stock decrement, the error propagates. The saga must retain `PREPARED` and retry with the **same** `Idempotency-Key` after database recovery. Never replace this with a terminal `INSUFFICIENT_STOCK` response or a new stock operation key. This behavior has authored unit fault-injection tests, but no PostgreSQL process-kill/COMMIT-loss test has executed.

## Interpretation and handoff

- `PREPARED` can be before inventory side effects; old rows require recovery or explicit verified rejection, **not blind stock release**.
- `STOCK_RESERVED` has a reported reservation; a missing stock journal is a signal for investigation, not proof that stock was never reserved.
- `PAYMENT_UPDATED` requires confirmation that the applicable COD/prepaid financial state agrees with the absolute order total **before** order lines are advanced.
- `COMPENSATING` means stock release may have failed or its outcome is uncertain; retries must use the same persisted request-specific rollback key.
- `COMMITTING` should normally be internal to a short PostgreSQL transaction; persistent rows in this state demand review.
- `COMPLETED` and `FAILED` are terminal for this specific intent, not evidence that external settlement or physical inventory reconciliation is correct.

Stock journal `status='committed'` is not a guarantee that all financial or order effects completed. A missing or noncommitted journal can reflect legacy/incomplete evidence and must not prompt guessed inventory adjustments.

## Review criteria

1. Execute `pnpm --filter @faltu/db build` and `pnpm test:integration` on a disposable PostgreSQL database with #284 schema. Test same-key replay, distinct-key fencing, payment sync timeout, stale lease reclamation, stock compensation and process death.
2. Run this SQL against a sanitised fixture with one row in each nonterminal state and at least one missing stock journal; manually reconcile expected aggregate counts.
3. Check the report completes within 30 seconds, yields no customer/order identifiers, and never writes business tables.
4. Document stale-state alert thresholds and an owner-reviewed recovery playbook before production monitoring. Do not put the query on the customer request path.
5. Keep `add_items_after_checkout` disabled until payments/order/inventory QA approve safe replay and amount reconciliation.

**Owners:** `order-lifecycle-engineer` (saga semantics), `commerce-fulfillment-engineer` (stock journal), `payments-ledger-engineer` (financial truth), `qa-reliability` (fault injection) and `devops-sre` (read-only operations). Profiles are ownership recommendations; agents have not independently run.
