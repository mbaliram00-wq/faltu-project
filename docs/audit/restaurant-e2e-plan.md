**Status:** Partial

# Restaurant App — E2E Plan

Companion to `docs/audit/zomato-partner-ux-review.md` (§6 addendum). Covers the Zomato-partner-parity restaurant console (`apps/restaurant-web` + its `/orders` `/payments` `/dispatch` `/catalog` `/spark` `/ads` HTTP surface). Baseline already green: `pnpm verify` = PASS=177 FAIL=0, route smoke = 28/28.

## 1. Summary of the restaurant app build (current state)

- **Surfaces:** Orders board (lane chips New/Preparing/Ready/Out-for-delivery with counts), Intake/Pause, Menu with 86, Feedback (rating list + reply + dish-ratings drill), Outlets (store switcher), Grow (campaign manager), Spark (deterministic ask), Notifications.
- **Role-aware:** kitchen is KPI/Spark/Feedback-blind (cards hidden, not zeroed); controls gated by route's real role set; `friendlyError` names the role.
- **Money:** integer paisa only; buyer-visible totals agree with partner bill (add-on fold, ordinals).
- **Live updates:** ops WebSocket (`connectOpsSocket`) drives refresh; badge shows LIVE/SYNCING.
- **Verified live (this pass):** lanes render, switch-store mints store-scoped token, customer-counts (ordinals), dish-ratings probe (avg=4.0, orders=2), Spark grounded answer, Grow create/activate/pause + rankAds score=750, Mode-Q picker pick floor, dispatch assign + assignment read, role walls (kitchen 403 named).

## 2. Preconditions

- Docker stack up: `docker compose up -d` (postgres :5434, redis :6379, monolith :3000, ws-gateway :3001).
- Monolith image must be FRESH — rebuild if any commit since last build: `docker compose build monolith ws-gateway && docker compose up -d`.
- Dev DB seeded: `pnpm db:seed` (SEED store `22222222…` is grocery-dark by design; Mode Q applies).
- Rate cap: compose sets `RATE_LIMIT_MAX=100000`; if running `make dev` locally, export `RATE_LIMIT_MAX=100000`.
- JWT secret alignment: container uses `development-docker-secret-at-least-32-chars!!`; local `.env` differs — sign tokens with the container secret when driving the API directly.
- Mint tokens: `pnpm mint-token kitchen|partner|manager|admin` (or sign via `packages/utils/dist/auth.js`).

## 3. Bring-up

```bash
docker compose build monolith ws-gateway
docker compose up -d
JWT_SECRET='development-docker-secret-at-least-32-chars!!' pnpm demo:e2e   # legacy; see §6
pnpm --filter @faltu/restaurant-web dev   # :5182
pnpm --filter @faltu/buyer-web dev        # :5173 (for sponsored badge)
```

## 4. Harness options (pick one)

| Option | Speed | Coverage | Notes |
|--------|-------|----------|-------|
| A. Script-only (house) | fast (~2 min) | route + state | `node scripts/demo-e2e.mjs` + targeted smoke; no UI visuals |
| B. Browser (chrome-devtools MCP) | medium | visual + DOM + network | real browser, screenshots; needs vite dev servers |
| C. Maestro (mobile/web flows) | slow | full UI flows | needs booted emulator/simulator; best for buyer-mobile parity |

Recommendation: **A first (baseline), then B for visual-only bits (lanes, badge, drill, TTS).** C only if mobile parity is in scope.

## 5. Test matrix

### A. Money & order lifecycle (script)
- Happy path: buy → pay (HMAC webhook) → auto-accept (Mode Q) → picker PICKING → PACKED → dispatch assign → DELIVERED → SETTLED; buyer `/notifications` + mark read; buyer-visible total = partner bill total (paisa).
- Fail path: pack → auto-assign → FAILED_DELIVERY → RETURNED (stock release verified).
- Cart path: add items → checkout → pay; reorder from delivered order.
- Add-on fold: add-on line items included in `totalPaisa` and partner bill.
- Ordinals: `GET /stores/:id/customer-counts` returns per-buyer counts; kitchen → 403.

### B. Batch-4 runtime assertions (script + browser)
- **Lanes:** lane chips render with counts; counts update on socket push (move an order status → chip count changes).
- **Rider line:** `GET /dispatch/assignments/:orderId` returns riderId after assign; refetch on status flip (keyed by `orderId:status`).
- **TTS:** 🔊 Speak button present; `speechSynthesis` utterance fires (browser only; manual listen).
- **Outlets:** `listMyStores` → `switchStore` re-mints store-scoped token; console reloads on that outlet.
- **Dish ratings:** `GET /stores/:id/dish-ratings` returns inherited stars × unit weight; drill expands; kitchen → 403.
- **Grow:** list/pause/activate/create over `/ads/campaigns`; ₹→integer paisa; manager denied; rankAds score surfaces in buyer feed; pause removes from feed.
- **Spark:** `POST /spark/ask` grounded answer (source=facts, contains ₹); kitchen 403 names role; chips clickable.
- **Sponsored badge:** `badge-sponsored` renders on product cards where campaign scored > 0 (currently: flat list + productBadges + search template; React ProductCard gap logged).

### C. Role walls (script)
- Kitchen: customer-counts 403, dish-ratings 403, spark 403 (message names kitchen), Grow create denied.
- Manager: Grow create denied (400/403), statements/outlets gated.
- Buyer: assignment read store-less; switch-store denied.
- Admin: store-less reads return `—`, no intake PATCH.

### D. Visual (browser only)
- Partner console: lanes + counts, SYNCING→LIVE after socket, Outlets 7 rows, Grow rows + form, Feedback drill expands, Spark chips.
- Buyer feed: Sponsored badge on Amul Butter 100g, sponsored-first reorder.
- Mobile (Maestro, optional): Grow card, dish drill state, Spark chips, logout resets.

### E. Perf / coverage
- `pnpm verify` green (PASS=177 FAIL=0) before commit.
- No stale `.js`/`.d.ts` in `src/` after build.

## 6. Exit criteria

1. All A+B+C assertions green on a freshly rebuilt image.
2. `pnpm verify` green.
3. Screenshots captured for: partner lanes+LIVE, Outlets, Grow, Feedback drill, buyer Sponsored badge.
4. Pre-push hook passes (verify rerun).

## 7. Failure triage policy

- Route 404 on a recently added endpoint → rebuild the container first (container drift), do not touch code.
- `demo:e2e` happy-path break on Mode Q → expected; ticket it, do not silently patch.
- 403 copy must name the role; a swallowed 403 must never render as zero/empty.
- Money: any float or `cents` in a new path fails verify; fix before commit.
- Log every runtime finding in `docs/audit/lessons-ledger.md` (promotion path: rule → AGENTS.md hard rule → verify check).

## 8. Known open items (ticketed)

- demo:e2e Mode Q rewrite (script predates e8b0654).
- ✓ React `ProductCard.tsx` Sponsored badge — wired `sponsoredIds` through `syncReactState` (verified live: badge renders on Amul Butter 100g).
- Batch-4 review cuts awaiting product calls: multi-outlet aggregation board, permission matrix + web staff UI, mobile TTS (expo-speech), store-scoped Offers.