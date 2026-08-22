import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().url().default('postgresql://faltu:werpassword@localhost:5434/faltudb?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(32),
  /** Stage 1 payment webhook shared secret (header `x-webhook-secret`). */
  PAYMENT_WEBHOOK_SECRET: z.string().min(8).default('dev-webhook-secret-change-me'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  KAFKA_BROKER: z.string().default(''), // empty = bus off; set to Redpanda Kafka API (compose platform profile :19092) to enable
  /** Tier-3 fraud advisory (FRAUD_DETECTION.md): local Ollama when enabled. */
  LLM_ENABLED: z.enum(['1', '0']).default('0'),
  /** Local Ollama for embeddings/LLM (hybrid search seam). */
  OLLAMA_URL: z.string().default('http://localhost:11434'),
  RATE_LIMIT_MAX: z.coerce.number().default(200),
  WS_GATEWAY_URL: z.string().default('http://localhost:3001'),
  /** CORS allowed origin(s). Comma-separated list supported (Vite UIs). */
  API_URL: z.string().default('http://localhost:3000'),
  /** Extra CORS origins (comma-separated). Defaults cover local Vite ports. */
  CORS_ORIGINS: z
    .string()
    .default(
      [5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180, 5181]
        .flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`])
        .join(','),
    ),
  /**
   * Mount prototype route groups (B2B/AI/DR/passkey security center, etc.).
   * Default off — spine-only. Set `true`/`1` to enable.
   */
  ENABLE_PROTOTYPES: z
    .string()
    .optional()
    .transform((v) => v === '1' || v?.toLowerCase() === 'true')
    .pipe(z.boolean()),
  /** Razorpay (A3 — real PSP). Optional for dev; required for production. */
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_API_BASE: z.string().url().default('https://api.razorpay.com/v1'),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  /** Comma-separated known-bad IPs/prefixes for the adaptive risk engine. */
  RISK_BAD_IPS: z.string().default(''),
  /**
   * Explicit opt-in for `POST /auth/dev-login` (mints JWTs for any userId).
   * The endpoint is always dead in production; outside production it is
   * dead unless this is '1'. Security audit H1 — NODE_ENV alone was not a
   * safe gate (defaults to development).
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
  RP_ID: z.string().optional(), // passkey relying-party id (code default localhost)
  RP_NAME: z.string().optional(), // passkey relying-party name (code default Faltu)
  ORIGIN: z.string().optional(), // passkey origin (code default http://localhost:3000)
  SCIM_TOKEN: z.string().optional(), // gates SCIM mount; unset = disabled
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
}).superRefine((env, ctx) => {
  if (env.NODE_ENV === 'production') {
    if (env.JWT_SECRET === 'development-secret-not-for-production') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be a real secret in production (the dev default is not acceptable)',
      });
    }
    if (env.PAYMENT_WEBHOOK_SECRET === 'dev-webhook-secret-change-me') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PAYMENT_WEBHOOK_SECRET'],
        message: 'PAYMENT_WEBHOOK_SECRET must be a real secret in production (the dev default is not acceptable)',
      });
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
