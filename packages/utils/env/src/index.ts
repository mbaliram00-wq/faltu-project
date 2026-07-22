import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().url().default('postgresql://werone:werpassword@localhost:5434/weronedb?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_FALLBACK_URL: z.string().default('redis://localhost:6380'),
  JWT_SECRET: z.string().min(32).default('development-secret-not-for-production'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  KAFKA_BROKER: z.string().default('localhost:9092'),
  RATE_LIMIT_MAX: z.coerce.number().default(200),
  WS_GATEWAY_URL: z.string().default('http://localhost:3001'),
  API_URL: z.string().default('http://localhost:3000'),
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
