# Stage 62 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 62 **lite** done enough (notifications offset)

> Complements Stage 1–61. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Offset (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /notifications?offset=0…10000` |
| A2 | Compose | With limit / unreadOnly / type |
| A3 | Client | `listNotifications({ offset })` |
| A4 | Unit | skip in findMany |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1–B4 | typecheck / test / contract / demo | |

---

## C. Deferred

- Cursor pagination / total count
