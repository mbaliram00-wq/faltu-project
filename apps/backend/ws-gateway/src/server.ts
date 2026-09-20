import { Redis } from 'ioredis';
import { logger } from '@faltu/utils/logger';
import { createWsGateway } from './gateway.js';

export { createWsGateway } from './gateway.js';
export type { WsGateway, WsGatewayOptions } from './gateway.js';

/**
 * Minimal validated env read (no zod dep — plain checks, monolith-style fatal).
 * Vars: PORT, REDIS_URL, KAFKA_BROKER (optional), KAFKA_CONSUMER_GROUP_ID
 * (optional), JWT_SECRET (required ≥32; dev secret refused in production),
 * WS_ALLOWED_ORIGINS (comma-separated; default localhost dev ports).
 */
interface WsEnv {
  port: number;
  redisUrl: string;
  kafkaBroker: string | undefined;
  kafkaConsumerGroupId: string | undefined;
  jwtSecret: string;
  allowedOrigins: string[] | undefined;
}

const DEV_ORIGINS = [
  5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180, 5181,
].flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]);

function readEnv(): WsEnv {
  // WS_PORT wins so a shared shell/.env PORT (meant for the monolith) can't
  // collide with the gateway's default 3001 under `pnpm eco dev`.
  const portRaw = process.env['WS_PORT'] ?? process.env['PORT'] ?? '3001';
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    logger.fatal({ port: portRaw }, 'PORT must be an integer 1–65535');
    process.exit(1);
  }

  const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
  const kafkaBroker = process.env['KAFKA_BROKER'] ? process.env['KAFKA_BROKER'] : undefined;
  const kafkaConsumerGroupId = process.env['KAFKA_CONSUMER_GROUP_ID'];

  const jwtSecret = process.env['JWT_SECRET'] ?? '';
  if (!jwtSecret || jwtSecret === '<your-jwt-secret>' || jwtSecret.length < 32) {
    logger.fatal({}, 'JWT_SECRET must be set (≥32 chars) — ws-gateway authenticates every client with it');
    process.exit(1);
  }
  if (process.env['NODE_ENV'] === 'production' && jwtSecret === 'development-secret-not-for-production') {
    logger.fatal({}, 'JWT_SECRET must be a real secret in production (the dev default is not acceptable)');
    process.exit(1);
  }

  let allowedOrigins: string[] | undefined;
  const rawOrigins = process.env['WS_ALLOWED_ORIGINS'];
  if (rawOrigins) {
    allowedOrigins = rawOrigins
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowedOrigins.length === 0) {
      logger.fatal({}, 'WS_ALLOWED_ORIGINS set but empty — use comma-separated origins or unset for defaults');
      process.exit(1);
    }
  }

  return { port, redisUrl, kafkaBroker, kafkaConsumerGroupId, jwtSecret, allowedOrigins };
}

const env = readEnv();

// Two connections: a subscriber-mode client rejects PUBLISH, so pub and sub are separate (as in the monolith).
const pub = new Redis(env.redisUrl);
const sub = new Redis(env.redisUrl);

const gw = createWsGateway({
  redis: pub,
  subscriber: sub,
  kafkaBrokers: env.kafkaBroker ? [env.kafkaBroker] : undefined,
  kafkaConsumerGroupId: env.kafkaConsumerGroupId,
  allowedOrigins: env.allowedOrigins ?? DEV_ORIGINS,
});

gw.server.listen(env.port, () => {
  logger.info({ port: env.port }, 'ws-gateway started');
});

// Graceful shutdown: close ws server + Kafka consumers so the consumer group
// leaves cleanly (stale members delay the next rebalance by sessionTimeout).
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void (async () => {
      await Promise.race([gw.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
      // Await the Redis teardown so the sockets close before exit (fire-and-forget
      // quit can be cut off by process.exit).
      await Promise.allSettled([pub.quit(), sub.quit()]);
      process.exit(0);
    })();
  });
}