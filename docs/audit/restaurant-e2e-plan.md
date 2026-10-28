**Status:** Partial

# Restaurant App — E2E Plan

Companion world-class gap plan: `docs/audit/restaurant-partner-world-class-plan.md`.

Companion to `docs/audit/zomato-partner-ux-review.md`. Covers the Zomato-partner-parity restaurant console (`apps/restaurant-web` :5182 + `apps/restaurant-mobile`) and its HTTP surface (`/orders`, `/payments`, `/dispatch`, `/catalog`, `/spark`, `/ads`, `/stores`, `/notifications`).

Baseline already green: `pnpm verify` = PASS=177 FAIL=0, route smoke = 28/28.

## 1. Summary of the restaurant app build (current state)

- **Surfaces:** Orders board (lane chips New/Preparing/Ready/Out-for-delivery with counts), Intake/Pause, Rush hour toggle, Menu with 86 + variants + category timings + add-ons, Feedback (rating list + reply + dish-ratings drill), Outlets (store switcher), Grow (campaign manager), Spark (deterministic ask), Notifications, Owner's Hub report (mobile).
- **Role-aware:** `CONSOLE_ROLES = {kitchen, partner, manager, admin}`. Kitchen is KPI/Spark/Feedback-blind (cards hidden, not zeroed); controls gated by route's real role set; `friendlyError` names the role.
- **Money:** integer paisa only; buyer-visible totals agree with partner bill (add-on fold, ordinals).
- **Live updates:** ops WebSocket (`connectOpsSocket`) drives refresh; badge shows LIVE/SYNCING; 120s poll fallback.
- **Verified live:** lanes render, switch-store mints store-scoped token, customer-counts (ordinals), dish-ratings probe (avg=4.0, orders=2), Spark grounded answer, Grow create/activate/pause + rankAds score=750, Mode-Q picker pick floor, dispatch assign + assignment read, role walls (kitchen 403 named).

## 2. Preconditions

- Docker stack up: `docker compose up -d` (postgres :5434, redis :6379, monolith :3000, ws-gateway :3001).
- Monolith image must be FRESH — rebuild if any commit since last build: `docker compose build monolith ws-gateway && docker compose up -d`.
- Dev DB seeded: `pnpm db:seed` (SEED store `22222222…` is grocery-dark by design; Mode Q applies).
- Rate cap: compose sets `RATE_LIMIT_MAX=100000`; if running `make dev` locally, export `RATE_LIMIT_MAX=100000`.
- JWT secret alignment: container uses `development-docker-secret-at-least-32-chars!!`; local `.env` differs — sign tokens with the container secret when driving the API directly.
- Mint tokens: `pnpm mint-token kitchen|partner|manager|admin` (or sign via `packages/utils/dist/auth.js`).

Seed constants (from `scripts/demo-e2e.mjs`):

| Name | Value |
|---|---|
| buyerId | `11111111-1111-4111-8111-111111111111` |
| kitchenId | `cccccccc-cccc-4ccc-8ccc-cccccccccccc` |
| partnerId | `88888888-8888-4888-8888-888888888888` |
| storeId (Mode Q) | `22222222-2222-4222-8222-222222222222` |
| productId (butter) | `33333333-3333-4333-8333-333333333333` (4500 paisa) |
| product2Id | `44444444-4444-4444-8444-444444444444` (12500 paisa) |

## 3. Bring-up

```bash
docker compose build monolith ws-gateway
docker compose up -d
OTP_HMAC_SECRET='development-docker-secret-at-least-32-chars!!' pnpm demo:e2e
pnpm --filter @faltu/restaurant-web dev   # :5182
pnpm --filter @faltu/buyer-web dev        # :5173 (sponsored badge)
```

## 4. Harness options

| Option | Speed | Coverage | Notes |
|---|---|---|---|
| A. Script-only (house) | fast (~2 min) | route + state | `node scripts/demo-e2e.mjs` + targeted smoke; no UI visuals |
| B. Browser (chrome-devtools MCP) | medium | visual + DOM + network | real browser, screenshots; needs vite dev servers |
| C. Maestro (mobile/web flows) | slow | full UI flows | needs booted emulator/simulator; best for buyer-mobile parity |

Recommendation: **A first (baseline), then B for visual-only bits (lanes, badge, drill, TTS).** C only if mobile parity is in scope.

## 5. Test matrix

### A. Money & order lifecycle (script)

Happy path:
1. Buyer checkout + pay (HMAC webhook) → auto-accept (Mode Q) → picker PICKING → PACKED → dispatch assign → DELIVERED → SETTLED.
2. Buyer `/notifications` + mark read.
3. Buyer-visible total = partner bill total (paisa), add-on fold included.
4. Fail path: pack → auto-assign → FAILED_DELIVERY → RETURNED (stock release verified).
5. Cart path: add items → checkout → pay.
6. Reorder: `POST /cart/reorder` from delivered order.
7. Add-on fold: add-on line items included in `totalPaisa` and partner bill.
8. Ordinals: `GET /stores/:id/customer-counts` returns per-buyer counts; kitchen → 403.

### B. Batch-4 runtime assertions (script + browser)

- **Lanes:** lane chips render with counts; counts update on socket push (move an order status → chip count changes).
- **Rider line:** `GET /dispatch/assignments/:orderId` returns riderId after assign; refetch on status flip (keyed by `orderId:status`).
- **TTS:** 🔊 Speak button present; `speechSynthesis` utterance fires (browser only; manual listen).
- **Outlets:** `listMyStores` → `switchStore` re-mints store-scoped token; console reloads on that outlet.
- **Dish ratings:** `GET /stores/:id/dish-ratings` returns inherited stars × unit weight; drill expands; kitchen → 403.
- **Grow:** list/pause/activate/create over `/ads/campaigns`; ₹→integer paisa; manager denied; rankAds score surfaces in buyer feed; pause removes from feed.
- **Spark:** `POST /spark/ask` grounded answer (source=facts, contains ₹); kitchen 403 names role; chips clickable.
- **Sponsored badge:** `badge-sponsored` renders on product cards where campaign scored > 0 (flat list + productBadges + search template; React ProductCard wired).

### C. Role walls (script)

| Role | Endpoint | Expected |
|---|---|---|
| kitchen | `GET /stores/:id/customer-counts` | 403 names role |
| kitchen | `GET /stores/:id/dish-ratings` | 403 names role |
| kitchen | `POST /spark/ask` | 403 names role |
| kitchen | `POST /ads/campaigns` | denied |
| manager | `POST /ads/campaigns` | 400/403 |
| manager | Outlets/Grow write | gated |
| buyer | `GET /dispatch/assignments/:orderId` | store-less read |
| buyer | `POST /me/switch-store` | denied |
| admin (store-less) | Intake PATCH | no store → read-only card |
| admin (store-less) | customer-counts | returns `—` |

### D. Visual (browser only)

Partner console:
- Lanes + counts, SYNCING→LIVE after socket.
- Outlets 7 rows (when seeded multi-outlet).
- Grow rows + form.
- Feedback drill expands.
- Spark chips.
- TTS button + utterance.

Buyer feed:
- Sponsored badge on Amul Butter 100g.
- Sponsored-first reorder.

### E. Perf / coverage

- `pnpm verify` green (PASS=177 FAIL=0) before commit.
- No stale `.js`/`.d.ts` in `src/` after build.
- `pnpm check:api-contract` + `pnpm check:docs` green if HTTP/docs touched.

## 6. Detailed browser E2E steps (chrome-devtools MCP)

Preconditions: vite dev servers running (`:5182` restaurant, `:5173` buyer), monolith fresh.

1. Open `http://localhost:5182`; paste partner JWT; Save & load.
2. Confirm role badge + store id; LIVE badge after socket.
3. Orders: verify lane chips counts match table; expand a ticket; check veg dots, mods, bill; click 🔊 Speak (manual listen); click Print (browser print dialog).
4. Accept an order (prep minutes input 15) → status moves; lane counts update.
5. Start preparing → Mark ready; rider line resolves on expand.
6. Refuse flow: IOOS opens picker; tick dishes; Refuse & 86; verify 86'd rows in Menu.
7. Intake: Pause → Resume; Rush hour toggle.
8. Outlets: switch store → token re-mints; console reloads; header pill updates.
9. Menu: search, category chips, edit price/desc/image, 86 toggle, Restock all.
10. Feedback: search, star filter, reply; View dish ratings drill.
11. Grow: list campaigns; create (bid ₹ → paisa); pause/activate; verify buyer feed badge + pause removes.
12. Spark: click suggestion chip; ask; verify grounded answer with ₹.
13. Notifications: mark read/all read.
14. Buyer web `:5173`: sponsored badge on Amul Butter 100g; sponsored-first order.

Capture screenshots for: partner lanes+LIVE, Outlets, Grow, Feedback drill, buyer Sponsored badge.

## 7. Detailed API smoke commands (script)

Token mint (container secret):

```bash
OTP_HMAC_SECRET='development-docker-secret-at-least-32-chars!!' node -e "const {signToken}=require('./packages/utils/dist/auth.js'); signToken({sub:'88888888-8888-4888-8888-888888888888',role:'partner',storeId:'22222222-2222-4222-8222-222222222222'}).then(t=>console.log(t))"
```

Core probes:

```bash
# lanes / orders
curl -s -H "Authorization: Bearer $TOK" http://localhost:3000/orders | jq '.orders | group_by(.status) | map({status:.[0].status,count:length})'

# customer counts (ordinal)
curl -s -H "Authorization: Bearer $TOK" "http://localhost:3000/stores/22222222-2222-4222-8222-222222222222/customer-counts?buyerIds=11111111-1111-4111-8111-111111111111"

# dish ratings
curl -s -H "Authorization: Bearer $TOK" "http://localhost:3000/stores/22222222-2222-4222-8222-222222222222/dish-ratings?limit=10"

# outlets
curl -s -H "Authorization: Bearer $TOK" http://localhost:3000/me/stores

# switch store (re-mint)
curl -s -X POST -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' \
  -d '{"storeId":"<other>"}' http://localhost:3000/me/switch-store

# spark
curl -s -X POST -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' \
  -d '{"storeId":"22222222-2222-4222-8222-222222222222","question":"How were sales this week?"}' \
  http://localhost:3000/spark/ask

# grow
curl -s -H "Authorization: Bearer $TOK" "http://localhost:3000/ads/campaigns?storeId=22222222-2222-4222-8222-222222222222"
curl -s -X POST -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' \
  -d '{"storeId":"22222222-2222-4222-8222-222222222222","productId":"33333333-3333-4333-8333-333333333333","bidPaisa":100}' \
  http://localhost:3000/ads/campaigns

# dispatch assignment
curl -s -H "Authorization: Bearer $TOK" http://localhost:3000/dispatch/assignments/<orderId>
```

Role-wall probes (expect 403 naming role):

```bash
KITCHEN_TOK=... # mint kitchen role
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $KITCHEN_TOK" \
  "http://localhost:3000/stores/22222222-2222-4222-8222-222222222222/customer-counts?buyerIds=11111111-1111-4111-8111-111111111111"
```

## 8. Maestro (optional, mobile parity)

- Boot emulator (`scripts/e2e-up.sh`).
- Run `apps/restaurant-mobile` flows if present; otherwise manual: login with partner JWT, verify Home KPIs, Orders tabs, Menu 86, More → alerts mute persists.
- Web twin checks via chrome-devtools MCP only (no Maestro web flows currently).

## 9. Exit criteria

1. All A+B+C assertions green on a freshly rebuilt image.
2. `pnpm verify` green.
3. Screenshots captured for: partner lanes+LIVE, Outlets, Grow, Feedback drill, buyer Sponsored badge.
4. Pre-push hook passes (verify rerun).

## 10. Failure triage policy

- Route 404 on a recently added endpoint → rebuild the container first (container drift), do not touch code.
- `demo:e2e` happy-path break on Mode Q → expected; ticket it, do not silently patch.
- 403 copy must name the role; a swallowed 403 must never render as zero/empty.
- Money: any float or `cents` in a new path fails verify; fix before commit.
- Log every runtime finding in `docs/audit/lessons-ledger.md` (promotion path: rule → AGENTS.md hard rule → verify check).

## 11. Known open items (ticketed)

- demo:e2e Mode Q rewrite (script predates e8b0654).
- React `ProductCard.tsx` Sponsored badge — wired `sponsoredIds` through `syncReactState` (verified live).
- Batch-4 review cuts awaiting product calls: multi-outlet aggregation board, permission matrix + web staff UI, mobile TTS (expo-speech), store-scoped Offers.
- Mobile TTS needs native `expo-speech` (web uses `speechSynthesis`).
- `GET /stores/:storeId/metrics` (AOV, bad orders, funnel, dish trends) exists but no partner UI consumes it yet.