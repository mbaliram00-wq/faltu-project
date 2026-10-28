# Engineer Onboarding (Stage 1)

**Last Updated:** 2026-07-25
**Status: Implemented**

> **Purpose:** Get a new engineer from clone to a successful API call using documentation alone.
> **Audience:** Backend, full-stack, and platform engineers.
> **Reading path:** [STAGE1_READING_LIST.md](./STAGE1_READING_LIST.md) ·
> **Truth hierarchy:** [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) → [API.md](./API.md) → [MONOREPO.md](./MONOREPO.md).
> **Stuck?** [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) · **Auth:** [AUTHENTICATION.md](./AUTHENTICATION.md) ·
> **Contribute:** [CONTRIBUTING.md](./CONTRIBUTING.md) · **Index:** [README.md](./README.md).

---

## 1. What Faltu is (Stage 1)

Faltu is a hyperlocal delivery platform. **Stage 1** is a modular monolith:

| Process | Port | Responsibility |
| --- | --- | --- |
| `@faltu/monolith` | 3000 | HTTP API: health, OpenAPI, orders, payments, inventory |
| `@faltu/ws-gateway` | 3001 | WebSocket fan-out + `GET /health` |
| PostgreSQL | 5434 | Source of truth (Prisma) |
| Redis | 6379 | Rate limit + WS pub/sub |

**Live modules:** `order`, `payment`, `inventory` under `packages/modules/`. Everything else in architecture docs is **Planned** until listed in IMPLEMENTATION_STATUS.

---

## 2. Prerequisites

| Tool | Version |
| --- | --- |
| Node.js | 24 LTS |
| pnpm | 10.33.0 (via Corepack) |
| Docker + Compose | 24+ / v2 |

---

## 3. Setup (first time)

```bash
git clone <repo-url> faltu && cd faltu
make setup          # install, docker up, schema push, seed, build packages
pnpm eco dev        # build libs + monolith + WS gateway
```

Verify:

```bash
curl -sS http://localhost:3000/health
curl -sS http://localhost:3001/health
curl -sS http://localhost:3000/openapi.json | head -c 120
```

---

## 4. Demo seed IDs (must match API.md)

Created by `pnpm eco db:seed` (`packages/db/prisma/seed-ids.ts`):

| Entity | UUID |
| --- | --- |
| Buyer | `11111111-1111-4111-8111-111111111111` |
| Admin | `99999999-9999-4999-8999-999999999999` |
| Store | `22222222-2222-4222-8222-222222222222` |
| Product (Amul Butter, 4500 paisa) | `33333333-3333-4333-8333-333333333333` |

Inventory for store+product: **available 42**, **reserved 3**.

---

## 5. First authenticated API call

Stage 1 has no login endpoint. Mint a JWT with `OTP_HMAC_SECRET` from `.env`:

```bash
export TOKEN=$(pnpm mint-token)   # buyer|admin|partner|picker|rider|kitchen|manager|support|supplier
```

```bash
export TOKEN='<paste token>'

# Create order (2 × 4500 = 9000 paisa)
curl -sS -X POST http://localhost:3000/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "storeId": "22222222-2222-4222-8222-222222222222",
    "items": [{"productId": "33333333-3333-4333-8333-333333333333", "quantity": 2}]
  }'

# Inventory level
curl -sS "http://localhost:3000/inventory/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333" \
  -H "Authorization: Bearer $TOKEN"
```

Full contract: [API.md](./API.md). Machine contract: `GET /openapi.json`.

**Faster path:** with `make dev` running, `pnpm demo:e2e` walks buy→pay→ops→dispatch→deliver, fail→return, **cart checkout**, catalog search, and notifications.

---



Checkout + confirm (amount defaults to order total; confirm advances status):

```bash
# ORDER_ID from previous response
curl -sS -X POST http://localhost:3000/payments/checkout \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"orderId\":\"$ORDER_ID\"}"
# then POST /payments/$PAY_ID/confirm with { "gatewayTxId": "sim_1" }
# webhook alt: POST /payments/webhook + header x-webhook-secret
```

## 6. Day-to-day commands

| Command | Purpose |
| --- | --- |
| `pnpm eco dev` / `make dev` | Local servers (monolith + WS gateway) |
| `pnpm demo:e2e` | Full lifecycle API smoke (+ notifs, fail→return) |
| `pnpm ws:smoke` | WebSocket subscribe + Redis fanout |
| `pnpm verify` | Full gate (typecheck, test, lint, build, api-contract, docs) |
| `pnpm check:api-contract` | OpenAPI ↔ routes ↔ matrix ↔ API.md |
| `pnpm check:docs` | Docs Status, links, excellence checks |
| `pnpm eco db:seed` | Re-apply demo data |
| `make db-reset` | Wipe Docker volumes + re-seed |
| `pnpm test` / `pnpm test:integration` | Unit / integration ([TEST_CATALOG.md](./TEST_CATALOG.md)) |

---

## 7. Where to change what

| Change | Primary code | Docs to update |
| --- | --- | --- |
| New HTTP endpoint | `packages/modules/<domain>/` + monolith mount | `openapi.yml`, `API.md`, `API_CONTRACT_MATRIX.md` |
| Seed / demo IDs | `packages/db/prisma/seed-ids.ts` + `seed.ts` | API.md seed table + examples |
| Env vars | `packages/utils/src/env.ts` | `ENV.md`, `.env.example` |
| Architecture decision | `docs/adr/` | `DECISIONS.md` index |

---

## 8. Assumptions and limitations

| Assumption | Limitation |
| --- | --- |
| Local JWT with shared secret is enough for Stage 1 | No Firebase/login HTTP API yet |
| Seed data is safe for demos | Not production data |
| Single monolith process | No multi-service mesh |
| Global rate limit | Not per-endpoint buckets |

---

## 9. References

- [SETUP.md](./SETUP.md) — detailed environment
- [API.md](./API.md) — full API reference
- [MONOREPO.md](./MONOREPO.md) — workspace layout
- [CONTRIBUTING.md](./CONTRIBUTING.md) — PR and quality rules
- [RUNBOOK.md](./RUNBOOK.md) — incidents
- [standards/documentation-excellence.md](./standards/documentation-excellence.md) — how we write docs
