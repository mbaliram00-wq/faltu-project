# Stage 65 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 65 **lite** done enough (clear all notifications)

> Complements Stage 1–64. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Clear all (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `DELETE /notifications` → `{ deleted }` |
| A2 | Scope | Caller JWT subject only |
| A3 | Client | `clearAllNotifications` |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1–B4 | typecheck / test / contract / demo | |

---

## C. Deferred

- Soft-archive / undo window
