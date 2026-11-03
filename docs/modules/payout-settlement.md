# payout-settlement Module

**Last Updated:** 2026-11-03
**Status: Implemented**
**Package:** `@faltu/modules/payout-settlement`
 · **Mount:** `/payouts`

## Overview

Payout ledger, clawbacks, financial settlement rows; PSP payout execution is an external seam. Client-supplied payout destinations are rejected until a trusted server-side beneficiary lookup exists.

## Settlement formulas

- **Rider** (both modes): flat `₹25` per delivered order, no deductions. Constant `RIDER_DROP_PAISA` in `service.ts`.
- **Partner** (menu stores only, `Store.cuisine` set): 15% of `totalPaisa - deliveryFeePaisa`. Dark stores (`cuisine` null) get no partner line — platform owns the inventory.

## Partner statement response

`GET /payouts/settlements` stays self-scoped for partner/rider sessions. Current responses include `orderCount` and `payout` (explicit `null` means no payout row exists). An omitted `payout` field during a rolling deployment identifies an older server response and means the payout state is unknown, not absent. The nested payout is a minimal read-only projection: ID, amount, method, status, gateway reference, created time and processed time. It deliberately excludes account snapshots and internal failure reasons. `PAYOUT_CREATED` is a settlement workflow state, not proof of successful receipt; check the linked payout's own `status`.

The API still does not expose separate GST, TDS, refund or other adjustment lines. Do not present them as calculated or audited amounts.

## Files

`packages/modules/payout-settlement/src/` — routes, service, types and tests.
