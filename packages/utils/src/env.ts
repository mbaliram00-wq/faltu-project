import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().url().default('postgresql://werone:werpassword@localhost:5434/weronedb?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_FALLBACK_URL: z.string().default('redis://localhost:6380'),
  JWT_SECRET: z.string().min(32).default('development-secret-not-for-production'),
  /** Stage 1 payment webhook shared secret (header `x-webhook-secret`). */
  PAYMENT_WEBHOOK_SECRET: z.string().min(8).default('dev-webhook-secret-change-me'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  KAFKA_BROKER: z.string().default('localhost:9092'),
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

/** CORS allowlist: API_URL + CORS_ORIGINS (comma-separated). */
export function getCorsOrigins(env: Env = getEnv()): string[] {
  const parts = [env.API_URL, env.CORS_ORIGINS]
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(parts)];
}
