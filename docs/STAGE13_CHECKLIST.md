# Stage 13 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 13 **lite** done enough (timeline ETA + buyer Track UI)

> Complements Stage 1–12. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. ETA on timeline (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Fields | `GET /orders/:id/timeline` includes `etaMinutes`, `phase` |
| A2 | Heuristic | Status + city SLA (`getSlaMinutes`); null when terminal |
| A3 | SLA source | Monolith resolves city config by `defaultStoreId` / Gurgaon fallback |
| A4 | Pure helpers | `estimateEtaMinutes`, `orderPhase` unit-tested |
| A5 | Smoke | `pnpm demo:e2e` asserts positive ETA on paid in-progress order |

---

## B. Buyer UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Track | buyer-web **Track** loads timeline panel |
| B2 | Display | phase badge, ETA, event list |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |

---

## D. Deferred

- Live rider GPS ETA
- Map polyline tracking
- Push on phase change
