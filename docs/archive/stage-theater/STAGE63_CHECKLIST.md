# Stage 63 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 63 **lite** done enough (product sort)

> Complements Stage 1–62. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Sort (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `sort=name\|price_asc\|price_desc` |
| A2 | Paths | `/catalog/search` + `/stores/:id/products` |
| A3 | Client | `searchCatalog({ sort })` |
| A4 | Buyer | cycle Sort A–Z / ₹↑ / ₹↓ |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1–B4 | typecheck / test / contract / demo | |

---

## C. Deferred

- Typesense native sort param (memory re-sort for now)
- popularity / rating sort
