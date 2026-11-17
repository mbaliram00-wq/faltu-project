# Stage 1 Completion Checklist

**Last Updated:** 2026-07-25
**Status: Implemented** — operator/dev sign-off for “Stage 1 done enough”

> Not a release ceremony. Run when declaring Stage 1 complete or cutting a freeze.
> Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Runtime (local)

| # | Check | How |
| --- | --- | --- |
| A1 | Infra up | `docker compose up -d` · Postgres + Redis healthy |
| A2 | Schema + seed | `pnpm --filter @faltu/db db:push` · `pnpm db:seed` |
| A3 | Monolith + WS | `make dev` · `curl -sf localhost:3000/health` · `curl -sf localhost:3001/health` (there is no `checks.prototypes` health gate) |
| A3b | Dev login | `curl -sS -X POST localhost:3000/auth/dev-login -H 'content-type: application/json' -d '{"userId":"11111111-1111-4111-8111-111111111111","role":"buyer"}'` → opaque access-session token (non-prod) |
| A4 | Full API smoke | `pnpm demo:e2e` (deliver, fail→return, notifications, **cart checkout**, catalog search) |
| A5 | WebSocket fanout | `pnpm ws:smoke` |
| A6 | Opaque session mint | `pnpm mint-token buyer` (and supported local demo roles) returns an opaque session token accepted by the API |
| A7 | Buyer cart | UI or curl: `POST /cart/items` → `POST /cart/quote` → review server total → `POST /cart/checkout` with returned `quoteId` (Redis key `faltu:cart:*`) |

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | Typecheck | `pnpm typecheck` |
| B2 | Unit tests | `pnpm test` |
| B3 | Workspace integrity | `pnpm check:workspace` |
| B4 | API contract | `pnpm check:api-contract` |
| B5 | Docs checks | `pnpm check:docs` (or full `pnpm verify`) |

## C. Surface inventory (must exist)

| Area | Evidence |
| --- | --- |
| Domain modules | **order, payment, inventory, notification, dispatch, catalog, cart** on monolith |
| HTTP contract | OpenAPI + API.md + matrix in sync (`check:api-contract`) |
| Vite role UIs | buyer, admin, partner, support, picker, rider, kitchen, manager, supplier |
| Expo role shells | same 9 roles under `apps/*-mobile` |
| Stock lifecycle | HARD reserve on create; release cancel/return; consume deliver |
| Dispatch | `POST /dispatch/assign` + queue UIs (partner/manager/rider) |
| Catalog search | Postgres via `/catalog/search` + `?q=` on products (`backend: postgres`) |
| Cart | Redis-backed (`faltu:cart:*`, 7d) + buyer-web/mobile |
| Notifications | Durable Prisma rows + buyer/admin/support UIs |
| Realtime | order status → Redis `ws:broadcast` → ws-gateway |

## D. Explicitly out of Stage 1 (do not block)

- Required Typesense (optional opt-in only; Postgres always works)
- OpenSearch / semantic search product
- Automatic rider matching (H3, scoring, batching)
- Location ingestion / maps
- FCM/APNs/SMS providers
- Firebase Auth / passkeys / BFF
- Temporal, Redpanda, microservices split
- Full Expo product UX (KYC onboarding apps, offline)

## E. Sign-off

| Role | Name | Date | Notes |
| --- | --- | --- | --- |
| Eng | | | A–C green |
| Product (optional) | | | Demo path acceptable |

---

## One-command recap

```bash
make setup   # once
make dev     # terminal 1
pnpm demo:e2e && pnpm ws:smoke
pnpm verify
```
