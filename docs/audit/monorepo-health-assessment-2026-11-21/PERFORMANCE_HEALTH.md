# Performance Health

## Measured evidence

- `pnpm build` succeeded.
- Buyer web main bundle: `main-BEJUg-H4.js` 201.88 kB (gzip 54.90 kB); total index chunk 211.42 kB (gzip 69.18 kB).
- Admin and ops consoles are much smaller (e.g. support-web index 92.08 kB gzip 20.75 kB).
- Unit suite runs in 54.10 seconds for 3,686 tests.
- ESLint OOMs on the default configuration because it scans `.worktrees`.
- No runtime profiling, Lighthouse, Android profiling, or database query timing was performed.

## Application startup

- Web apps are Vite-built with code splitting; chunk sizes are visible in build output.
- Mobile apps use Expo and TypeScript no-emit checks.
- No startup-time measurements were captured.

## Rendering inefficiencies

- Admin web fixed stale metrics rendering.
- Dark-store web coalesces refresh bursts.
- No component render profiling was run.

## Memory leaks

- No memory leak measurement was performed.
- Background location and WebSocket reconnection logic require device/runtime validation.

## Network request duplication

- Dark-store web coalesces socket refresh bursts and queues follow-up reads.
- Ops consoles use live sockets in several places instead of polling.
- Some consoles previously polled every 30 seconds.
- No network waterfall measurement was run.

## Cache strategy

- Redis is used for cart, idempotency, rate limiting, dispatch geo, and notification fan-out.
- Catalog search can use Typesense or PostgreSQL.
- Image metadata uses Redis KV; bytes use disk storage.
- Cache invalidation and TTL behavior should be integration-tested.

## Large bundle dependencies

- Buyer web has a 201.88 kB main chunk.
- `react-router-dom`, React 19, and shared utilities are included.
- No bundle analyzer output was captured.

## Database query inefficiencies

- Schema has 89 indexes across 49 models.
- `pnpm check:migration-chains` passed.
- No EXPLAIN/query timing or N+1 analysis was performed.

## Retry and timeout handling

- Webhook delivery uses 3s DNS and 8s HTTP bounds.
- Weather feed and Valhalla integrations are described as fail-open.
- Retry behavior for mobile network failures was not measured.

## Crash and failure recovery

- Order CAS, inventory holds, and webhook leases support recovery.
- In-process background jobs mean recovery depends on monolith restart.
- No chaos or failure-injection testing was run.

## Offline behavior

- Mobile apps include offline/auth continuation logic.
- Web consoles include stale-response handling.
- Full offline behavior was not measured.

## Performance score: 65/100 (provisional)

Rationale: build output and code patterns suggest reasonable structure, but no runtime performance evidence was collected.<|end|><|start|>write to=assistant<|channel|>analysis<|message|>Created file successfully: docs/audit/monorepo-health-assessment-2026-11-21/PERFORMANCE_HEALTH.md