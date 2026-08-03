# Stage 64 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 64 **lite** done enough (stores q filter)

> Complements Stage 1–63. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Filter (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /stores?q=` name/location contains |
| A2 | Client | `listStores({ q })` |
| A3 | Unit | prisma where OR |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1–B4 | typecheck / test / contract / demo | |

---

## C. Deferred

- City / geo filter on stores
