# Prototype packages (gated)

**Last Updated:** 2026-08-02  
**Status: Implemented** (policy)

Packages under `packages/modules/{supplier,kitchen,pharmacy,subscriptions,gourmet,shopping-assistant,pickpath,dr,experiments,passkey,scim,bnpl,risk-engine,policy}` and `packages/{ai-gateway,session-manager}` are **prototypes** until promoted. Removed 2026-08 (zero consumers): `ads`, `private-label`, `partners`, `web-tokens` (kept — design-token CSS), `search-rrf` (folded into catalog), `mcp-gateway`, `feature-flags`. Promoted 2026-08-17: `images` (mounted unconditionally — seed `/images/:id` URLs + placeholder fallback).

## Runtime

| Flag | Effect |
| --- | --- |
| `ENABLE_PROTOTYPES` unset/false | Monolith spine only (Stage 1 contract) |
| `ENABLE_PROTOTYPES=true` | Mount B2B/AI/DR/passkey/security-center routes |

Health: `GET /health` → `checks.prototypes` = `on` \| `off`.

Buyer-web hides Smart/Pharmacy/Security cards when prototypes off. Use **Dev login (seed buyer)**.

## Promotion rule

Promote only when **all** true:

1. Prisma model + migration (no default `mem*Kv`)
2. Mounted with tests + `demo:e2e` path
3. OpenAPI + API_CONTRACT_MATRIX entry
4. Documented in IMPLEMENTATION_STATUS as ✅

Until then: leave packages in place (imports/tests), do not expand surface.

## Quarantine

Not deleted (workspace + unit tests still useful). Do not add new prototype modules without spine need.
