# Stage 6 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 6 **lite** done enough (post-delivery buyer return + restock)

> Complements Stage 1–5 checklists. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)  
> Target design: [REVERSE_LOGISTICS.md](./REVERSE_LOGISTICS.md)

---

## A. Post-delivery returns (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | State graph | `DELIVERED → RETURN_REQUESTED → RETURNED` |
| A2 | Request API | `POST /orders/:id/return` `{ reason? }` as buyer, status DELIVERED |
| A3 | Window | ≤24h after DELIVERED event (`RETURN_WINDOW_MS`) |
| A4 | Complete API | `POST /orders/:id/return/complete` as partner/manager/admin/support/rider |
| A5 | Stock | Complete restocks AVAILABLE (`restockLines`); RTO RETURNED still `releaseLines` |
| A6 | Flag | `buyer_returns` kill switch → 409 `FEATURE_DISABLED` |
| A7 | UI | buyer-web **Return** on DELIVERED rows |
| A8 | Smoke | `pnpm demo:e2e` request + complete after happy-path deliver |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred (full reverse logistics)

- RETURN_PICKED_UP / inspection / partial line returns
- Auto payment refund on complete
- Image evidence / FSSAI claims pipeline
- RTO restocking fee
