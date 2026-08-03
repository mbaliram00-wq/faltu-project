# Changelog

**Last Updated:** 2026-08-03  
**Status: Implemented** (release notes — spine honesty; not stage theater)

Keep a Changelog style. Only real releases / honesty fixes.

Historical micro-stage spam (Stages 6–530 narrative):  
[`archive/CHANGELOG-through-2026-08-02.md`](./archive/CHANGELOG-through-2026-08-02.md)  
Archived checklists: [`archive/stage-theater/`](./archive/stage-theater/).

## [Unreleased]

### Changed

- **Delivery matching (spine):** 6-factor weighted RiderScore on `POST /dispatch/offers` (ETA-to-store/buyer via Haversine proxy, surge, rating, idle fairness, store familiarity; scores + factors persisted on `DispatchOffer`); H3 res-9 hex membership index + kRing nearest-rider query on `GET /dispatch/nearest` (k_ring ≤ 4); Hungarian batch solver `solveBatchAssignment` (O(n³) Kuhn–Munkres, greedy fallback >100 riders, brute-force-verified). Coarse geohash buckets keep serving 25km pool scans.
- **Location ingestion (spine):** speed/heading/accuracy/battery telemetry; 422 `SPEED_ANOMALY` (>250 km/h) / `HEX_JUMP_ANOMALY` (derived teleport) guards — bad fixes never stored; per-rider 1 ping/5s throttle → 429 `RATE_LIMITED` + `Retry-After`.
- **Dynamic pricing (spine):** rule-based surge multiplier (`GET /dispatch/surge` — demand/supply × peak-hour × rain, cap 3.0) feeding the offer-path surge factor.
- **Recommendations (spine):** co-purchase + popularity on OrderItem history (`GET /stores/:id/recommendations`).
- **Fraud (spine):** `FraudScore` audit row per order — temporal-anomaly, amount-spike (3σ/7-day), device/address velocity (Redis TTL windows; `deviceId`/`deliveryAddress` now persisted on `Order`); Tier-3 LLM advisory (rules > 0.6 → Ollama via `@faltu/ai-gateway`, `LLM_ENABLED=1`, logged, never decides).
- **Header API versioning (spine):** `Accept-Version` negotiation, `WerOne-Version`/`WerOne-Latest-Version`, RFC 9745 `Deprecation` + RFC 8594 `Sunset`, 410 `version_sunset` / 400 `unknown_version` — global middleware in monolith.
- **`@faltu/ai-gateway` fixed:** was `noEmit` (never built, zero consumers); composite build + providers exported — first consumer: fraud Tier-3.
- **`AppError` headers:** error middleware forwards `Retry-After` etc.; `rateLimited()` helper (429).

### Truth freeze updates

- Status rows above moved 🧪; remaining ❌ = external infra (Redpanda/Temporal/Scylla/HTTPS/PSP/push/ONNX/Valhalla, ML models) + deliberate deferrals (API GW per ADR-036, per-version handler forks, peak-window collector — repo has no background timers by design).

### Changed

- **Truth freeze:** `IMPLEMENTATION_STATUS.md` rewritten — ✅ only for durable spine; prototypes marked 🧪.
- **Stage theater archived:** `docs/STAGE{6..530}_CHECKLIST.md` → `docs/archive/stage-theater/` (525 files). Active checklists: Stage 1–5 only.
- **CHANGELOG slimmed:** prior mega-log moved to archive; stop claiming “39/39 roadmap shipped”.
- **`ENABLE_PROTOTYPES`** (default off): monolith mounts spine only; B2B/AI/DR/passkey/security-center behind flag. Health `checks.prototypes` = `on`|`off`.
- **`POST /auth/dev-login`**: local JWT for seeded users (404 in production).
- **Mock PSP helpers** (`mockPspWebhook` / `mockGatewayTxId`) for webhook auth demos.
- **Inventory reserve**: atomic `updateMany` with `quantity >= n` (no oversell race).
- **buyer-web**: spine mode hides prototype cards; Dev login button; prototypes badge from health.
- **`docs/PROTOTYPES.md`**: promotion / quarantine policy.

### Fixed

- **demo:e2e SEED** was missing `adminId`, `product2Id`, `product3Id`, and both
  substitute prices — admin tokens signed with `sub: undefined` (broke
  `POST /returns/:id/inspect` with a 500) and the cross-category substitute
  call dropped its id. All ids/prises now match `seed-ids.ts`.
- **Seed substitute price**: cheese 9000 → 5000 paisa — inside the documented
  1.3× substitution cap (butter 4500 → ≤5850). The old price made the
  `substitute` smoke 409 `SUBSTITUTE_TOO_EXPENSIVE` on a fresh seed.
- **demo:e2e returns assertion**: verified approved-return auto-refund via the
  payment ledger (`GET /payments/by-order/:id`) instead of `order.refund`,
  which only exists on the return/cancel POST responses, not the GET order model.
- **docs**: `demo:e2e` header + `IMPLEMENTATION_STATUS.md` smoke section note
  that the monolith needs `RATE_LIMIT_MAX=100000` for the suite.
- Docs no longer present Map/KV prototypes and heuristic AI as production-complete.
