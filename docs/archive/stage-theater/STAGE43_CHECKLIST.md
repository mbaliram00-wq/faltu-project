# Stage 43 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 43 **lite** done enough (confirm clear favorites)

> Complements Stage 1–42. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Confirm clear (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | UI | buyer-web **Clear saved** → `window.confirm` when list non-empty |
| A2 | Cancel | Dismiss confirm → no API call |
| A3 | API | Unchanged `DELETE /favorites` |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | (no new paths) |

---

## C. Deferred

- Soft-delete with restore window
- Undo toast after clear
