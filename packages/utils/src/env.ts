import { z } from 'zod';

function isPlaceholderProductionValue(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized.length === 0 ||
    /^(?:<|replace|change|changeme|example|placeholder|your(?:[-_ ]|$)|development|dev-only|local-dev)/.test(normalized) ||
    new Set(['development-secret-not-for-production', 'development-docker-secret-at-least-32-chars!!', 'dev-webhook-secret-change-me', 'werpassword']).has(normalized);
}

function isUnsafeProductionSecret(value: string): boolean {
  const normalized = value.trim();
  return normalized.length !== value.length ||
    isPlaceholderProductionValue(normalized) ||
    normalized.length < 32 ||
    new Set(normalized.toLowerCase()).size < 12;
}

/** Provider-issued secrets may be shorter than our own HMAC keys, but never placeholders. */
function isUnsafeProviderSecret(value: string): boolean {
  const normalized = value.trim();
  return normalized.length !== value.length ||
    isPlaceholderProductionValue(normalized) ||
    normalized.length < 16 ||
    new Set(normalized.toLowerCase()).size < 8;
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '::1' || host === '[::1]' || host === '::' || host === '[::]' ||
    host === '0.0.0.0' || host === '127' || host.startsWith('127.') ||
    host.startsWith('::ffff:127.') || host.startsWith('[::ffff:127.') || host.endsWith('.localhost');
}

function isSecureRedisUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'rediss:' && !isLoopbackHost(url.hostname) && !isUnsafeProductionSecret(decodeURIComponent(url.password));
  } catch { return false; }
}
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().url().default('postgresql://faltu:werpassword@localhost:5434/faltudb?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_FALLBACK_URL: z.string().optional(),
  OTP_HMAC_SECRET: z.string().min(32),
  /** Stage 1 payment webhook shared secret (header `x-webhook-secret`). */
  PAYMENT_WEBHOOK_SECRET: z.string().min(8).default('dev-webhook-secret-change-me'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  KAFKA_BROKER: z.string().default(''), // empty = bus off; set to Redpanda Kafka API (compose platform profile :19092) to enable
  /** Tier-3 fraud advisory (FRAUD_DETECTION.md): local Ollama when enabled. */
  LLM_ENABLED: z.enum(['1', '0']).default('0'),
  /** Local Ollama for embeddings/LLM (hybrid search seam). */
  OLLAMA_URL: z.string().default('http://localhost:11434'),
  RATE_LIMIT_MAX: z.coerce.number().default(200),
  /** CORS allowed origin(s). Comma-separated list supported (Vite UIs). */
  API_URL: z.string().default('http://localhost:3000'),
  /** Extra CORS origins (comma-separated). Defaults cover local Vite ports. */
  CORS_ORIGINS: z
    .string()
    .default(
      [5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180, 5181, 5182]
        .flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`])
        .join(','),
    ),
  /** Razorpay (A3 — real PSP). Optional for dev; required for production. */
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_API_BASE: z.string().url().default('https://api.razorpay.com/v1'),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  /** Experimental YouPI gateway is disabled in production and by default. */
  YOUPI_SANDBOX_ENABLED: z.enum(['0', '1']).default('0'),
  YOUPI_API_URL: z.string().url().optional(),
  YOUPI_CHECKOUT_ORIGIN: z.string().url().optional(),
  YOUPI_MERCHANT_ID: z.string().optional(),
  YOUPI_MERCHANT_API_KEY: z.string().optional(),
  YOUPI_WEBHOOK_SECRET: z.string().optional(),
  YOUPI_RETURN_URL: z.string().url().optional(),
  /**
   * Explicit opt-in for `POST /auth/dev-login` (mints a local session for an existing userId).
   * May be enabled only with NODE_ENV=development; test and production
   * configurations fail fast if this is set to '1'.
   */
  AUTH_DEV_LOGIN: z.enum(['1', '0']).default('0'),
  /**
   * Trust one X-Forwarded-For hop (express `trust proxy 1`). Set '1' ONLY
   * when a verified reverse proxy always fronts the monolith — otherwise
   * clients can spoof XFF and bypass per-IP rate limits. Security audit M2.
   */
  TRUST_PROXY: z.enum(['1', '0']).default('0'),
  // Optional feature seams — each is read raw elsewhere with a code-side
  // fallback or gates its own mount; validated here so boot surfaces typos.
  // (KEEP IN SYNC with raw reads; optional-only, no defaults — code owns fallbacks.)
  VALHALLA_URL: z.string().optional(), // road-network ETA (DELIVERY_MATCHING.md); unset = straight-line only
  WEATHER_FEED_URL: z.string().optional(), // surge weather factor (DYNAMIC_PRICING.md); unset = dry heuristic-only
  CDN_URL: z.string().optional(), // image serving base (code default https://cdn.faltu.app)
  UPLOAD_DIR: z.string().optional(), // POST /images/upload disk dir (code default ./uploads)
  PUSH_DEVICE_TOKEN: z.string().optional(), // mock push device (dev/test)
  OPENAPI_SPEC_DIR: z.string().optional(), // absolute dir with openapi.json/yml; unset = monorepo docs discovery
  TYPESENSE_URL: z.string().optional(), // product search; unset = Postgres ILIKE
  TYPESENSE_API_KEY: z.string().optional(), // Typesense key (code fallback 'xyz')
  OLLAMA_MODEL: z.string().optional(), // @faltu/ai-gateway OllamaProvider (code default qwen3:8b)
  OPENAI_API_KEY: z.string().optional(), // OpenAI-compatible chat completions key
  OPENAI_API_BASE: z.string().optional(), // OpenAI-compatible base URL (code default https://api.openai.com/v1)
  OPENAI_MODEL: z.string().optional(), // OpenAI-compatible model (code default gpt-4o-mini)
  FCM_SERVICE_ACCOUNT: z.string().optional(), // FCM HTTP v1 service account (path or inline JSON); unset = console
  SMS_WEBHOOK_URL: z.string().optional(), // generic SMS gateway webhook; unset = console
  EMAIL_WEBHOOK_URL: z.string().optional(), // generic email provider webhook; unset = console
  /** Masked rider-to-customer calling; disabled until Legal/Privacy + Exotel account approval. */
  RIDER_MASKED_CALL_ENABLED: z.enum(['1', '0']).default('0'),
  RIDER_MASKED_CALL_PRIVACY_APPROVED: z.enum(['1', '0']).default('0'),
  EXOTEL_LEADASSIST_TENANT_ID: z.string().optional(),
  EXOTEL_LEADASSIST_ACCOUNT_SID: z.string().optional(),
  EXOTEL_LEADASSIST_TOKEN: z.string().optional(),
  /** Operations-approved session TTL; Exotel permits 300s–170 days. No default is intentional. */
  EXOTEL_LEADASSIST_DURATION_SEC: z.coerce.number().int().min(300).max(14_688_000).optional(),
}).superRefine((env, ctx) => {
  const addIssue = (path: string, message: string) => ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: [path],
    message,
  });

  if (env.AUTH_DEV_LOGIN === '1' && env.NODE_ENV !== 'development') {
    addIssue('AUTH_DEV_LOGIN', 'AUTH_DEV_LOGIN may be enabled only in development');
  }

  if (env.RIDER_MASKED_CALL_ENABLED === '1') {
    if (env.RIDER_MASKED_CALL_PRIVACY_APPROVED !== '1') {
      addIssue('RIDER_MASKED_CALL_PRIVACY_APPROVED', 'Explicit Privacy/Legal approval is required before enabling masked rider calling');
    }
    if (!env.EXOTEL_LEADASSIST_TENANT_ID?.trim()) {
      addIssue('EXOTEL_LEADASSIST_TENANT_ID', 'Exotel LeadAssist tenant is required when masked rider calling is enabled');
    }
    if (!env.EXOTEL_LEADASSIST_ACCOUNT_SID?.trim()) {
      addIssue('EXOTEL_LEADASSIST_ACCOUNT_SID', 'Exotel LeadAssist account SID is required when masked rider calling is enabled');
    }
    if (!env.EXOTEL_LEADASSIST_TOKEN || isUnsafeProviderSecret(env.EXOTEL_LEADASSIST_TOKEN)) {
      addIssue('EXOTEL_LEADASSIST_TOKEN', 'A provider-issued Exotel LeadAssist token is required when masked rider calling is enabled');
    }
    if (env.EXOTEL_LEADASSIST_DURATION_SEC === undefined) {
      addIssue('EXOTEL_LEADASSIST_DURATION_SEC', 'Set an Operations-approved masked-call allocation duration (300 seconds–170 days)');
    }
  }

  if (env.NODE_ENV === 'production') {
    if (!Number.isInteger(env.RATE_LIMIT_MAX) || env.RATE_LIMIT_MAX < 1 || env.RATE_LIMIT_MAX > 5000) {
      addIssue('RATE_LIMIT_MAX', 'Production RATE_LIMIT_MAX must be an integer from 1 to 5000; values above 5000 switch endpoint limiters into test scaling');
    }
    if (process.env['AUTH_DEV_LOGIN'] !== '0') {
      addIssue('AUTH_DEV_LOGIN', 'Production must explicitly disable AUTH_DEV_LOGIN');
    }
    if (!process.env['DATABASE_URL']?.trim()) {
      addIssue('DATABASE_URL', 'DATABASE_URL must be explicitly configured in production');
    }
    try {
      const database = new URL(env.DATABASE_URL);
      const databasePassword = decodeURIComponent(database.password);
      if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.username || isUnsafeProductionSecret(databasePassword)) {
        addIssue('DATABASE_URL', 'Production database credentials must use a unique password of at least 32 characters');
      }
      if (!['require', 'verify-ca', 'verify-full'].includes(database.searchParams.get('sslmode') ?? '')) {
        addIssue('DATABASE_URL', 'Production PostgreSQL connections must explicitly require TLS with sslmode=require or stronger');
      }
      if (isLoopbackHost(database.hostname)) {
        addIssue('DATABASE_URL', 'Production DATABASE_URL must not target a loopback host');
      }
    } catch {
      addIssue('DATABASE_URL', 'Production DATABASE_URL must be a valid PostgreSQL URL');
    }

    try {
      const redis = new URL(env.REDIS_URL);
      const redisPassword = decodeURIComponent(redis.password);
      if (redis.protocol !== 'rediss:' || isUnsafeProductionSecret(redisPassword)) {
        addIssue('REDIS_URL', 'Production Redis must use rediss:// and a unique password of at least 32 characters');
      }
      if (isLoopbackHost(redis.hostname)) {
        addIssue('REDIS_URL', 'Production REDIS_URL must not target a loopback host');
      }
    } catch {
      addIssue('REDIS_URL', 'Production REDIS_URL must be a valid rediss:// URL');
    }

    if (isUnsafeProductionSecret(env.OTP_HMAC_SECRET)) {
      addIssue('OTP_HMAC_SECRET', 'Production OTP_HMAC_SECRET must be a unique random secret of at least 32 characters');
    }
    if (isUnsafeProductionSecret(env.PAYMENT_WEBHOOK_SECRET)) {
      addIssue('PAYMENT_WEBHOOK_SECRET', 'Production PAYMENT_WEBHOOK_SECRET must be a unique random secret of at least 32 characters');
    }

    if (env.REDIS_FALLBACK_URL) {
      if (!isSecureRedisUrl(env.REDIS_FALLBACK_URL)) {
        addIssue('REDIS_FALLBACK_URL', 'Production fallback Redis must use rediss://, a unique password of at least 32 characters and a non-loopback host');
      } else {
        const primaryRedis = new URL(env.REDIS_URL);
        const fallbackRedis = new URL(env.REDIS_FALLBACK_URL);
        if (decodeURIComponent(primaryRedis.password) === decodeURIComponent(fallbackRedis.password)) {
          addIssue('REDIS_FALLBACK_URL', 'Production fallback Redis must not reuse the primary Redis password');
        }
      }
    }

    try {
      const apiUrl = new URL(env.API_URL);
      if (apiUrl.protocol !== 'https:' || isLoopbackHost(apiUrl.hostname)) {
        addIssue('API_URL', 'Production API_URL must use HTTPS and a non-loopback host');
      }
    } catch {
      addIssue('API_URL', 'Production API_URL must be a valid HTTPS URL');
    }

    const origins = getCorsOrigins(env);
    for (const origin of origins) {
      try {
        const parsed = new URL(origin);
        if (parsed.protocol !== 'https:' || origin.includes('*') || isLoopbackHost(parsed.hostname) || parsed.origin !== origin) {
          addIssue('CORS_ORIGINS', 'Every production CORS origin must be an explicit HTTPS origin');
          break;
        }
      } catch {
        addIssue('CORS_ORIGINS', 'Every production CORS origin must be a valid HTTPS origin');
        break;
      }
    }

    if (env.YOUPI_SANDBOX_ENABLED === '1') {
      addIssue('YOUPI_SANDBOX_ENABLED', 'Experimental YouPI checkout must never be enabled in production');
    }
    if (env.RAZORPAY_KEY_ID || env.RAZORPAY_KEY_SECRET || env.RAZORPAY_WEBHOOK_SECRET) {
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET) {
        addIssue('RAZORPAY_KEY_ID', 'Configure the Razorpay key id, key secret and webhook secret together');
      } else {
        if (isPlaceholderProductionValue(env.RAZORPAY_KEY_ID)) {
          addIssue('RAZORPAY_KEY_ID', 'Production Razorpay key ID must be an actual provider-issued value, not a placeholder');
        }
        if (isUnsafeProviderSecret(env.RAZORPAY_KEY_SECRET)) {
          addIssue('RAZORPAY_KEY_SECRET', 'Production Razorpay key secret must be a non-placeholder provider-issued secret of at least 16 characters');
        }
        if (isUnsafeProductionSecret(env.RAZORPAY_WEBHOOK_SECRET)) {
          addIssue('RAZORPAY_WEBHOOK_SECRET', 'Production Razorpay webhook secret must be unique, random and at least 32 characters');
        }
      }
    }
  }
});


export type Env = z.infer<typeof envSchema>;

let _env: Env | null = null;

export function getEnv(): Env {
  if (!_env) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      console.error('Environment validation failed:');
      for (const issue of result.error.issues) {
        console.error(`  ${issue.path.join('.')}: ${issue.message}`);
      }
      process.exit(1);
    }
    _env = result.data;
  }
  return _env;
}

/** Test hook: drop the cached parse so a changed process.env re-parses. */
export function resetEnvCache(): void {
  _env = null;
}

/** CORS allowlist: API_URL + CORS_ORIGINS (comma-separated). */
export function getCorsOrigins(env: Env = getEnv()): string[] {
  const parts = [env.API_URL, env.CORS_ORIGINS]
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(parts)];
}
