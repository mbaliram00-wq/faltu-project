# payout-settlement Module

**Last Updated:** 2026-11-12
**Status: Ledger implemented; rider weekly settlement blocked pending approved rate card; live PSP payouts blocked**
**Package:** `@faltu/modules/payout-settlement`
 · **Mount:** `/payouts`

## Overview

Payout ledger, clawbacks and financial settlement rows. `POST /payouts/payout` creates an administrative ledger item only (`PENDING`); the payout module has no PSP client injection or outbound transfer path. For a settlement-linked ledger row, the service claims `READY → PAYOUT_CREATED` with a conditional write and inserts the `PENDING` payout in one Prisma transaction. Live transfers remain disabled until a server-managed beneficiary registry, verification/update/revocation lifecycle and sandbox/integration evidence are reviewed.

## Settlement formulas

- **Rider:** weekly rider settlement is deliberately blocked while there is no Finance/Operations-approved rate card. If the selected week contains delivered rider assignments, `POST /payouts/weekly` returns `409 RIDER_RATE_CARD_NOT_CONFIGURED` before writing any rider or partner settlement. Do not substitute a demo amount. Re-enable only with a versioned rate card, effective dates and immutable historical calculation inputs.
- **Partner** (menu stores only, `Store.cuisine` set): 15% of `totalPaisa - deliveryFeePaisa`. Dark stores (`cuisine` null) get no partner line — platform owns the inventory.

## Partner statement response

`GET /payouts/settlements` stays self-scoped for partner/rider sessions. Current responses include `orderCount` and `payout` (explicit `null` means no payout row exists). An omitted `payout` field during a rolling deployment identifies an older server response and means the payout state is unknown, not absent. The nested payout is a minimal read-only projection: ID, amount, method, status, gateway reference, created time and processed time. It deliberately excludes account snapshots and internal failure reasons. `PAYOUT_CREATED` is a settlement workflow state indicating a payout ledger item exists, not proof of successful receipt. New ledger-only rows remain `PENDING`; do not describe them as transferred or received.

The API still does not expose separate GST, TDS, refund or other adjustment lines. Do not present them as calculated or audited amounts.

## Files

`packages/modules/payout-settlement/src/` — routes, service, types and tests.
