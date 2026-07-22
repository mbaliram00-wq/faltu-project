# Environment Variables

> Reference for all documented environment variables across the WerOne monorepo.

**Last Updated:** 2026-07-21

<!-- AUTO-GENERATED:BEGIN env-vars -->

> Regenerate: `pnpm docs:update`

Copy [`.env.example`](../.env.example) to `.env` and fill in secrets. Service-specific examples live under
`apps/backend/**/.env.example` and `apps/**/.env.example` when present.

> **⚠️ Security warning:** The `.env.example` file must NEVER contain real credentials, API keys, or secrets. All values must be placeholder strings. Secrets go in CI/CD environment variables or Vault.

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
| `DATABASE_URL` | No | .env.example, apps/backend/payment/.env.example, apps/backend/order/.env.example, apps/backend/catalog/.env.example | `postgresql://faltu:<set-in-CI>@localhost:5432/faltudb?schema=public` |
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
| `FIREBASE_PROJECT_ID` | Yes | .env.example, apps/backend/catalog/.env.example | `faltu-dev` |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | Yes | .env.example, apps/backend/catalog/.env.example | `...` |
| `JWT_SECRET` | Yes | .env.example | `<set in CI/CD — do not commit>` |
| `KAFKA_BROKER` | No | apps/backend/catalog/.env.example | `localhost:9092` |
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
| `RAZORPAY_KEY_ID` | Yes | .env.example | `...` |
| `RAZORPAY_KEY_SECRET` | Yes | .env.example | `...` |
| `RAZORPAY_WEBHOOK_SECRET` | Yes | .env.example, apps/backend/payment/.env.example | `<set in CI/CD>` |
| `REDIS_FALLBACK_URL` | No | .env.example, apps/backend/logistics/.env.example | `redis://localhost:6380` |
| `REDIS_URL` | No | .env.example, apps/backend/logistics/.env.example, apps/backend/catalog/.env.example | `redis://localhost:6379` |
| `EXPERIMENT_SERVICE_URL` | No | AB_TESTING.md | `http://localhost:3030` |
| `SCHEMA_REGISTRY_URL` | No (Stage 2) | .env.example | `http://schema-registry.faltu.internal:8081` |
| `SCIM_ENABLED` | No | .env.example | `false` |
| `SCIM_RATE_LIMIT` | No | .env.example | `100` |
| `SESSION_MANAGER_URL` | No | .env.example | `http://localhost:3028` |
| `SKIP_ENV_VALIDATION` | No | .env.example | `true` |
| `SMS_API_KEY` | Yes | .env.example | `...` |
| `SMS_PROVIDER_URL` | No | .env.example | `https://api.sms-provider.com/v1/send` |
| `SMS_SENDER_ID` | No | .env.example | `WERONE` |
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
