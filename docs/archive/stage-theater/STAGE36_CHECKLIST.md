# Stage 36 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 36 **lite** done enough (favorites product names)

> Complements Stage 1–35. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Name resolve (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | List | `GET /favorites` items include optional `name` |
| A2 | Source | Composition-root Prisma product join |
| A3 | Missing | `name: null` when product deleted / unresolved |
| A4 | Storage | Redis still stores id-only (names not persisted) |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `FavoriteLine.name?: string \| null` |
| B2 | Buyer | Saved chips show name (fallback short id) |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | favorites list has seed product name |

---

## D. Deferred

- Prisma favorites table
- Add-all-favorites-to-cart multi-store picker
- Cross-device sync beyond Redis
