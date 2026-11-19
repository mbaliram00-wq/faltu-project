# Environment Variables

**Last Updated:** 2026-08-14
**Status: Partial** — Stage 1 runtime vars are validated in `@faltu/utils/env`; the long table below includes many
Planned / client / historical entries.

> Reference for environment variables across the Faltu monorepo.
>
> **Security:** `.env.example` must never contain real credentials. Rotation and inventory:
> [SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md). Auth vars: [AUTHENTICATION.md](./AUTHENTICATION.md).

## Stage 1 — Monolith runtime (`getEnv()`)

These are what the Stage 1 monolith reads via Zod (`packages/utils/src/env.ts`). Vars marked
"raw-read" are also in the schema as optional strings (typo check at boot) but the actual
value/fallback lives in the reading code — schema has no default for them:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `development` | `development` \| `production` \| `test` |
| `PORT` | No | `3000` | HTTP listen port (monolith) |
| `WS_PORT` | No | `3001` | ws-gateway listen port — takes precedence over `PORT` for the gateway, so a shared `.env`/shell `PORT=3000` (monolith) can't collide under `pnpm eco dev` |
| `DATABASE_URL` | No* | local Postgres URL | Prisma connection (*required in real deploys) |
| `REDIS_URL` | No | `redis://localhost:6379` | Rate limit, WS pub, **cart** keys `faltu:cart:*` (7d TTL) |
| `REDIS_FALLBACK_URL` | No | unset = failover off | Optional secondary Redis used when the primary is unreachable. Production: must be `rediss://` with a unique password (≠ primary) and a non-loopback host |
| `OTP_HMAC_SECRET` | **Yes** | — | HS256 signing/verify (monolith + ws-gateway; **≥32 chars**). No default — missing value fails boot fast (audit H2: the old dev placeholder default was a lie; `getSecretKey` throws anyway). Production boot **refuses** `development-secret-not-for-production` |
| `LOG_LEVEL` | No | `info` | Pino level |
| `KAFKA_BROKER` | No | unset = bus off | Redpanda Kafka API (compose `platform` profile — DEV_INFRA.md). Unset ⇒ event-bus consumers skipped at boot (fast, quiet). Set to `localhost:19092` (Redpanda) to enable — best-effort mirror; a dead broker fails fast (retries 0, 1s timeout), non-fatal |
| `LLM_ENABLED` | No | `0` | Fraud Tier-3 advisory (FRAUD_DETECTION.md): `1` wires local Ollama (see `OLLAMA_URL`/`OLLAMA_MODEL` in @faltu/ai-gateway) |
| `OLLAMA_URL` | No | `http://localhost:11434` | Local Ollama endpoint (@faltu/ai-gateway `OllamaProvider`) |
| `OLLAMA_MODEL` | No* | `qwen3:8b` (code) | Ollama model name — raw-read by @faltu/ai-gateway; schema-validated as optional |
| `OPENAI_API_KEY` | No* | — | OpenAI-compatible chat-completions key (@faltu/ai-gateway `OpenAiCompatibleProvider`; Azure/Groq/Together/vLLM via `OPENAI_API_BASE`) — raw-read, schema-validated as optional |
| `OPENAI_API_BASE` | No* | `https://api.openai.com/v1` (code) | Base URL for the OpenAI-compatible `/chat/completions` endpoint — raw-read, schema-validated as optional |
| `OPENAI_MODEL` | No* | `gpt-4o-mini` (code) | Default model for the OpenAI-compatible provider — raw-read, schema-validated as optional |
| `VALHALLA_URL` | No* | unset (code: straight-line ETA) | Road-network ETA (DELIVERY_MATCHING.md); haversine fail-open — raw-read, schema-validated as optional |
| `WEATHER_FEED_URL` | No* | unset (code: dry surge) | Open-Meteo-compatible base URL feeding the surge weather factor (DYNAMIC_PRICING.md; rain >10mm/h → ×1.3). Fail-open on error/timeout — raw-read, schema-validated as optional |
| `CDN_URL` | No* | `https://cdn.faltu.app` (code) | Image serving base — raw-read, schema-validated as optional |
| `UPLOAD_DIR` | No* | `./uploads` (code) | Local disk dir for `POST /images/upload` blobs (id = UUID, path-traversal safe). `CDN_URL` is the serving base; sharp WebP (max 1024px, q80) applies when installed — raw-read, schema-validated as optional |
| `OPENAPI_SPEC_DIR` | No* | unset (code: monorepo docs discovery) | Optional directory containing `openapi.json` / `openapi.yml` — raw-read, schema-validated as optional |
| `PUSH_DEVICE_TOKEN` | No* | unset | Mock push device token (dev/test) — raw-read, schema-validated as optional |
| `FCM_SERVICE_ACCOUNT` | No* | unset = console | FCM HTTP v1 service account (path to JSON or inline); console fallback — raw-read, schema-validated as optional |
| `EXPO_ACCESS_TOKEN` | No* | unset = anonymous | Expo push access token (optional — anonymous sends work but are rate-limited). When set, `createChannelProviders` selects the Expo push provider instead of FCM. Recommended for production. |
| `EXPO_PUSH_ENABLED` | No | unset = false | Set to `1` to force Expo push provider selection (anonymous, rate-limited). Use when `EXPO_ACCESS_TOKEN` is not available. |
| `METRICS_TOKEN` | No* | unset = admin auth only | Dedicated `/metrics` scrape credential (server-side only). Unset ⇒ `/metrics` requires an admin session. Also accepted as `x-metrics-token` header. Prometheus sends it as a bearer credential (it cannot set custom headers) — see `METRICS_TOKEN_FILE` and `infra/prometheus.yml` |
| `METRICS_TOKEN_FILE` | No* | unset | Path to a protected file holding the metrics token (Docker-style secret). Preferred over `METRICS_TOKEN`: the same file is read by Prometheus via `bearer_token_file` (mount `infra/secrets/`), so the value never sits in the compose env or the Prometheus config API |
| `ALLOW_DEMO_SEED` | No | unset = seeding refused | Must be `yes` for `pnpm db:seed` (destructive demo-fixture refresh, never a production migration). `NODE_ENV=production` is always rejected; by default only local PostgreSQL/Redis/Typesense hosts are accepted |
| `ALLOW_REMOTE_DEMO_SEED` | No | unset = remote targets refused | Additional opt-in (`yes`) required for remote demo seed targets. Remote PostgreSQL must be named `*_demo`/`*_dev`/`*_test`; production-like names are always refused |
| `TEST_DATABASE_URL` | No* | unset ⇒ `pnpm test:integration` refuses to run | **Dedicated, disposable database for the integration suite.** Must be a postgres URL whose database name contains `test` and must NOT resolve to the same database as `DATABASE_URL` (the working dev database). The suite creates it, pushes the schema (an empty database cannot lose data — no destructive flag), seeds it, runs against it and drops it on teardown. Guarded by `scripts/test-db-guard.ts`; a production `NODE_ENV` is rejected |
| `INTEGRATION_PORT` | No* | `3199` | Port for the monolith instance the integration suite starts (bound to the test database). A developer's server on `:3000` is never reused — that would point the suite at the working database |
| `SMS_WEBHOOK_URL` | No* | unset = console | Generic SMS gateway webhook (POST JSON `{to,title,body,data}`) — raw-read, schema-validated as optional |
| `EMAIL_WEBHOOK_URL` | No* | unset = console | Generic email provider webhook — raw-read, schema-validated as optional |
| `RIDER_MASKED_CALL_ENABLED` | No | `0` | Enables rider-initiated masked calls only when `RIDER_MASKED_CALL_PRIVACY_APPROVED=1` and all Exotel Lead Assist settings are valid; otherwise monolith boot fails closed |
| `RIDER_MASKED_CALL_PRIVACY_APPROVED` | No | `0` | Explicit Privacy/Legal approval gate; never set to `1` until provider DPA, notice, purpose, retention and access review are signed off |
| `EXOTEL_LEADASSIST_TENANT_ID` | No* | unset | Exotel Lead Assist tenant identifier; required when masked calling is enabled |
| `EXOTEL_LEADASSIST_ACCOUNT_SID` | No* | unset | Exotel account SID; required when masked calling is enabled |
| `EXOTEL_LEADASSIST_TOKEN` | No* | unset | Provider-issued ExoBridge/Lead Assist token; secret, server-only, required when enabled |
| `EXOTEL_LEADASSIST_DURATION_SEC` | No* | unset | Operations-approved Exotel allocation lifetime (300–14,688,000 seconds); no default; provider expires the virtual number automatically |
| `TYPESENSE_URL` | No* | (unset) | Optional product search; omit → Postgres only — raw-read, schema-validated as optional |
| `TYPESENSE_API_KEY` | No* | `xyz` (code) | Typesense API key when URL set — raw-read, schema-validated as optional |
| `RATE_LIMIT_MAX` | No | `200` | Max requests per 60s global window |
| `WS_ALLOWED_ORIGINS` | No | localhost dev ports + native loopback | ws-gateway WS handshake Origin allowlist (comma-separated). Mismatched Origin → close 1008. Unset = `http://localhost:5173–5181` + `127.0.0.1` variants, plus native loopback origins (`http://localhost`, `http://127.0.0.1`, `http://localhost:3001`, `http://127.0.0.1:3001`) — RN/okhttp sends the WS host as Origin |
| `KAFKA_CONSUMER_GROUP_ID` | No | `faltu-ws-gateway` | ws-gateway Kafka mirror consumer group id (only when `KAFKA_BROKER` set) |
| `API_URL` | No | `http://localhost:3000` | Primary CORS origin (and API base docs) |
| `CORS_ORIGINS` | No | :5173–:5182 | Extra comma-separated CORS origins for Vite UIs |
| `PAYMENT_WEBHOOK_SECRET` | No* | `dev-webhook-secret-change-me` | Header `x-webhook-secret` **or** `x-razorpay-signature` HMAC for `POST /payments/webhook` (**change in production**; production boot refuses the dev default — audit H2) |
| `AUTH_DEV_LOGIN` | No | `0` | Enables `POST /auth/dev-login` only when `NODE_ENV=development` and explicitly set to `1`; test, staging and production must keep it `0` (audit H1) |
| `TRUST_PROXY` | No | `0` | `1` sets express `trust proxy 1` (one XFF hop). Set ONLY behind a verified reverse proxy, else clients spoof X-Forwarded-For and bypass per-IP rate limits (audit M2) |

Copy [`.env.example`](../.env.example) to `.env` for local development.

---

## Full inventory (includes Planned / client)

<!-- AUTO-GENERATED:BEGIN env-vars -->

> Historical auto-generated inventory. Prefer the Stage 1 table above for running the monolith.

**Categories:** Auth / Identity, Cache / Messaging, Database, Expo / Client, Firebase, General, Payment (Razorpay),
Runtime / Security, Service Ports & URLs

| Variable | Required | Source | Example |
| --- | --- | --- | --- |
| `ADAPTIVE_RISK_ENABLED` | No | .env.example | `false` |
| `ANALYTICS_SERVICE_URL` | No | .env.example, apps/backend/catalog/.env.example | `http://localhost:3006` |
| `AUTH_SERVICE_URL` | No | .env.example | `http://localhost:3000` |
| `BFF_ENABLED` | No | .env.example | `false` |
| `BFF_SESSION_TTL_SECONDS` | No | .env.example | `86400` |
| `BFF_IDLE_TIMEOUT_SECONDS` | No | .env.example | `1800` |
| `CATALOG_SERVICE_URL` | No | .env.example, apps/backend/catalog/.env.example | `http://localhost:3001` |
| `DATABASE_URL` | No | .env.example | `postgresql://faltu:werpassword@localhost:5434/faltudb?schema=public` (host port 5434; `docker compose exec` inside container uses 5432) |
| `DEV_PUSH_TOKENS` | Yes | .env.example | `...` |
| `DISPATCH_SERVICE_URL` | No | .env.example, apps/backend/order/.env.example, apps/backend/catalog/.env.example | `http://localhost:3007` |
| `DPOP_ENABLED` | No | .env.example | `false` |
| `DPOP_PROOF_TTL_SECONDS` | No | .env.example | `60` |
| `EXPO_PUBLIC_API_URL` | No | .env.example, apps/admin-app/.env.example, apps/buyer-app/.env.example, apps/dark-store/.env.example, apps/delivery-app/.env.example, apps/partner-app/.env.example | `http://localhost:3000` |
| `EXPO_PUBLIC_DEMO_PASSWORD` | No | .env.example | `<set in CI/CD — do not commit actual values>` |
| `EXPO_PUBLIC_DEMO_VENDOR_ID` | No | .env.example | `<set in CI/CD>` |
| `EXPO_PUBLIC_FIREBASE_PROJECT_ID` | Yes | .env.example, apps/backend/catalog/.env.example | `faltu-dev` |
| `EXPO_PUBLIC_GEMINI_API_KEY` | Yes | .env.example, apps/buyer-app/.env.example, apps/support-agent-app/.env.example | `...` |
| `EXPO_PUBLIC_GEMINI_KEY` | Deprecated | .env.example | `...` (Legacy — use EXPO_PUBLIC_GEMINI_API_KEY) |
| `EXPO_PUBLIC_SENTRY_DSN` | No | .env.example, apps/buyer-app/.env.example, apps/delivery-app/.env.example, apps/picker-packer-app/.env.example, apps/kitchen-app/.env.example, apps/support-agent-app/.env.example, apps/manager-app/.env.example, apps/partner-app/.env.example, apps/admin-app/.env.example | `""` (Optional Sentry DSN for all 9 Expo apps) |
| `EXPO_PUBLIC_SOCKET_URL` | No | .env.example, apps/buyer-app/.env.example, apps/delivery-app/.env.example | `http://localhost:3000` |
| `EXPO_PUBLIC_USE_MOCK` | No | .env.example, apps/admin-app/.env.example, apps/buyer-app/.env.example, apps/dark-store/.env.example, apps/delivery-app/.env.example, apps/partner-app/.env.example | `false` |
| `EXPO_PUBLIC_VAPID_KEY` | Yes | .env.example | `...` |
| `EXPO_PUBLIC_ENABLE_COD_PROOF` | No | .env.example | `false` (Rider app: show proof-of-delivery + COD surfaces) |
| `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` | No | apps/buyer-mobile/.env.example | `""` (buyer-mobile live rider map and native address-pin adjustment — Google Maps Android tiles injected by `app.config.ts` at prebuild; iOS uses Apple Maps, no key. If missing on Android, address pin adjustment shows an explicit unavailable state and GPS/manual entry remains usable). **Create it restricted:** Google Cloud → enable *Maps SDK for Android* only → API restriction "Maps SDK for Android" → Application restriction "Android apps" with package `app.faltu.buyer` + SHA-1 of the signing cert (`./gradlew signingReport` in `apps/buyer-mobile/android` or Play App Signing). `apps/buyer-mobile/android/` is committed, so run `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=<key> npx expo prebuild -p android` once and commit the regenerated manifest — a restriction key is a public client id, safe to commit. Never ship the key unrestricted; without restrictions it is a billable secret. |
| `FIREBASE_PROJECT_ID` | Yes | .env.example, apps/backend/catalog/.env.example | `faltu-dev` |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | Yes | .env.example, apps/backend/catalog/.env.example | `...` |
| `OTP_HMAC_SECRET` | Yes | .env.example | `<set in CI/CD — do not commit>` |
| `KAFKA_BROKER` | No | .env.example | `localhost:19092` (Redpanda) |
| `LOGISTICS_SERVICE_URL` | No | .env.example, apps/backend/catalog/.env.example | `http://localhost:3003` |
| `NODE_ENV` | No | .env.example, apps/backend/payment/.env.example, apps/backend/payout/.env.example, apps/backend/dispatch/.env.example, apps/backend/logistics/.env.example, apps/backend/order/.env.example, apps/backend/catalog/.env.example, apps/backend/notification/.env.example, apps/backend/support/.env.example | `development` |
| `NOTIFICATION_SERVICE_URL` | No | .env.example, apps/backend/order/.env.example, apps/backend/catalog/.env.example | `http://localhost:3005` |
| `ORDER_SERVICE_URL` | No | .env.example, apps/backend/catalog/.env.example | `http://localhost:3002` |
| `PASSKEY_RP_ID` | No | .env.example | `faltu.app` |
| `PASSKEY_ALLOWED_ORIGINS` | No | .env.example | `https://faltu.app,https://admin.faltu.app,https://partner.faltu.app` |
| `PASSKEY_ENABLED` | No | .env.example | `false` |
| `PAYMENT_SERVICE_URL` | No | .env.example, apps/backend/catalog/.env.example | `http://localhost:3004` |
| `PAYOUT_SERVICE_URL` | No | .env.example, apps/backend/catalog/.env.example | `http://localhost:3008` |
| `PAYOUT_WEEKLY_SCHEDULE_DAY` | No | .env.example | `Monday` | Weekly payout batch day |
| `PAYOUT_WEEKLY_SCHEDULE_HOUR` | No | .env.example | `8` | Weekly payout batch hour |
| `PAYOUT_DAILY_SCHEDULE_HOUR` | No | .env.example | `8` | (Future — daily payout, not yet active. Weekly is the current schedule) |
| `PAYOUT_DAILY_SCHEDULE_MINUTE` | No | .env.example | `0` | (Future — daily payout, not yet active) |
| `PLATFORM_MAINTENANCE` | No | .env.example | `false` |
| `PORT` | No | apps/backend/payment/.env.example, apps/backend/payout/.env.example, apps/backend/dispatch/.env.example, apps/backend/logistics/.env.example, apps/backend/order/.env.example, apps/backend/catalog/.env.example, apps/backend/notification/.env.example, apps/backend/support/.env.example | `3004` |
| `RATE_LIMIT_MAX` | No | .env.example | `"200"` (Max requests per rate-limit window) |
| `RAZORPAY_API_BASE` | No | .env.example | `https://api.razorpay.com/v1` |
| `RAZORPAY_KEY_ID` | No* | .env.example | Razorpay key id — wires real refunds (A3.5) + payout PSP; absent = mock PSP (dev) |
| `RAZORPAY_KEY_SECRET` | No* | .env.example | Razorpay key secret (**set in production**) |
| `RAZORPAY_WEBHOOK_SECRET` | No* | .env.example | Razorpay webhook secret for `x-razorpay-signature`; falls back to `PAYMENT_WEBHOOK_SECRET` |
| `REDIS_URL` | No | .env.example, apps/backend/logistics/.env.example, apps/backend/catalog/.env.example | `redis://localhost:6379` |
| `EXPERIMENT_SERVICE_URL` | No | AB_TESTING.md | `http://localhost:3030` |
| `SCHEMA_REGISTRY_URL` | No (Stage 2) | .env.example | `http://schema-registry.faltu.internal:8081` |
| `SCIM_RATE_LIMIT` | No | .env.example | `100` |
| `SESSION_MANAGER_URL` | No | .env.example | `http://localhost:3028` |
| `SKIP_ENV_VALIDATION` | No | .env.example | `true` |
| `SMS_API_KEY` | Yes | .env.example | `...` |
| `SMS_PROVIDER_URL` | No | .env.example | `https://api.sms-provider.com/v1/send` |
| `SMS_SENDER_ID` | No | .env.example | `FALTU` |
| `STORE_ACCEPT_SLA_SWEEP_MS` | No | .env.example | `15000` |
| `SUPPORT_SERVICE_URL` | No | .env.example, apps/backend/catalog/.env.example | `http://localhost:3009` |
| `SEARCH_SERVICE_URL` | No | .env.example | `http://localhost:3010` |
| `PICKER_SERVICE_URL` | No | .env.example | `http://localhost:3011` |
| `INVENTORY_SERVICE_URL` | No | .env.example | `http://localhost:3012` |
| `LOCATION_SERVICE_URL` | No | .env.example | `http://localhost:3013` |
| `USER_SERVICE_URL` | No | .env.example | `http://localhost:3014` |
| `PRICING_SERVICE_URL` | No | .env.example | `http://localhost:3015` |
| `RATINGS_SERVICE_URL` | No | .env.example | `http://localhost:3016` |
| `DELIVERY_MATCHING_URL` | No | .env.example | `http://localhost:3017` |
| `SERVICEABILITY_URL` | No | .env.example | `http://localhost:3018` |
| `CART_SERVICE_URL` | No | .env.example | `http://localhost:3019` |
| `RECOMMENDATIONS_URL` | No | .env.example | `http://localhost:3020` |
| `B2B_SERVICE_URL` | No | .env.example | `http://localhost:3021` |
| `QCOM_SERVICE_URL` | No | .env.example | `http://localhost:3022` |
| `FRAUD_SERVICE_URL` | No | .env.example | `http://localhost:3023` |
| `STATE_MACHINE_URL` | No | .env.example | `http://localhost:3024` |
| `MODERATION_URL` | No | .env.example | `http://localhost:3025` |
| `WHATSAPP_API_TOKEN` | Yes | .env.example | `...` |
| `WHATSAPP_PHONE_NUMBER_ID` | Yes | .env.example | `...` |
| `WHATSAPP_PROVIDER_URL` | No | .env.example | `https://graph.facebook.com/v18.0/WHATSAPP_PHONE_NUMBER_ID/messages` |

<!-- AUTO-GENERATED:END env-vars -->

## Client / Vite (`import.meta.env`, build-time)

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `VITE_API_URL` | No | `http://localhost:3000` | Monolith base URL for the web UIs (buyer-web + consoles) |
| `VITE_WS_URL` | No | `ws://localhost:3001` | ws-gateway base URL — live push for buyer-web and the six ops consoles (ops:orders / user:{sub} channels) |

| `A2A_PUBLIC_BASE_URL` | No | `http://localhost:3000` | Public base URL baked into the A2A Agent Card served at `/.well-known/agent.json` (prototype `/ai/a2a` mount) |
