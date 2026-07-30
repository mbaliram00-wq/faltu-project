# Stage 66 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 66 **lite** done enough (promos includeDisabled)

> Complements Stage 1–65. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. includeDisabled (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /config/promos?includeDisabled=true` |
| A2 | Default | Without flag, only enabled (Stage 15) |
| A3 | Client | `listPromos({ includeDisabled })` |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1–B4 | typecheck / test / contract / demo | |

---

## C. Deferred

- Admin-only gate on includeDisabled
