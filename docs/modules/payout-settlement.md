# payout-settlement Module

**Last Updated:** 2026-08-19  
**Status: Implemented**  
**Package:** `@faltu/modules/payout-settlement`
 · **Mount:** `/payouts`

## Overview

Payout ledger, clawbacks, financial settlement rows; PSP payout execution is an external seam (❌ real transfers).

## Settlement formulas

- **Rider** (both modes): flat `₹25` per delivered order, no deductions. Constant `RIDER_DROP_PAISA` in `service.ts`.
- **Partner** (menu stores only, `Store.cuisine` set): 15% of `totalPaisa - deliveryFeePaisa`. Dark stores (`cuisine` null) get no partner line — platform owns the inventory.

## Files

`packages/modules/payout-settlement/src/` — routes, service, store.
