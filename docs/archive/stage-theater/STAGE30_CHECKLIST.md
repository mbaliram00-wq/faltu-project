# Stage 30 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 30 **lite** done enough (clear all favorites)

> Complements Stage 1–29. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Clear favorites (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | API | `DELETE /favorites` |
| A2 | Result | Empty list + `cleared` count |
| A3 | Store | Redis key deleted when empty |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `clearFavorites()` |
| B2 | Buyer | **Clear saved** button |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | clear all favorites |

---

## D. Deferred

- ~~Confirm dialog / undo~~ → **Stage 43** (confirm UI)
- Soft-delete with restore window
