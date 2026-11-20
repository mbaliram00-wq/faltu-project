# Stage 3 Lite Checklist

**Last Updated:** 2026-08-03
**Status: Implemented** — Stage 3 **lite** done enough (reorder + city config + checkout fee)

> Complements [STAGE1_CHECKLIST.md](./STAGE1_CHECKLIST.md) and [STAGE2_CHECKLIST.md](./STAGE2_CHECKLIST.md).
> Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Reorder (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Reorder API | `POST /cart/reorder` with buyer opaque session after a DELIVERED order exists |
| A2 | Explicit order | Body `{ orderId }` must own the order and fill cart lines |
| A3 | Default last | Empty body uses last DELIVERED (else newest with items) |
| A4 | Buyer UI | buyer-web / buyer-mobile **Order again** + recent orders list (per-row Again) |
| A5 | Smoke | `pnpm demo:e2e` ends with cart reorder from happy-path order |

---

## B. Multi-city config lite

| # | Check | How |
| --- | --- | --- |
| B1 | List cities | `GET /config/cities` → gurgaon + bangalore |
| B2 | Get city | `GET /config/cities/gurgaon` → fees + SLA |
| B3 | Redis overlay | Optional `SET faltu:city:gurgaon '{"deliveryFeePaisa":100}'` |
| B4 | Buyer UI | buyer-web/mobile city picker + fee/SLA |
| B5 | Checkout quote | `POST /cart/quote` `{ citySlug }` → server-priced `pricing.subtotalPaisa` + `appliedDeliveryFeePaisa` + `totalPaisa`; no order or HARD stock reservation |
| B6 | Free delivery | Subtotal ≥ freeDeliveryAbove → applied fee 0, `freeDeliveryApplied: true` |
| B7 | Smoke | `pnpm demo:e2e` obtains a quote, submits its `quoteId` to `POST /cart/checkout`, then verifies the order pricing breakdown |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | Typecheck | `pnpm typecheck` |
| C2 | Unit tests | `pnpm test` |
| C3 | API contract | `pnpm check:api-contract` |

---

## D. Explicitly still deferred (Stage 3+)

- Add-after-checkout (5-min window)
- AI reorder / LLM ranking
- Semantic search RRF
- Full MULTI_CITY_CONFIG (admin write, tax, compliance packs)
- H3 / map-match location pipeline → H3 index + kRing nearest live (see Stage 2); Valhalla/OSRM map-match still deferred
- Push providers, Temporal, Redpanda

---

## One-command recap

```bash
make dev
pnpm demo:e2e
```
