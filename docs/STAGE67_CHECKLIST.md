# Stage 67 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 67 **lite** done enough (cities q filter)

> Complements Stage 1–66. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Filter (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /config/cities?q=` slug/name contains |
| A2 | Client | `listCities({ q })` |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1–B4 | typecheck / test / contract / demo | |

---

## C. Deferred

- Geo-nearest cities ranking
