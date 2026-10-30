import { Redis } from 'ioredis';
import { prisma } from '@faltu/db';
import { logger } from '@faltu/utils/logger';
import {
  resolveSession,
  sessionKey,
  SESSION_REVOKED_PREFIX,
} from '@faltu/utils/auth';
import { isConnectionAuthorized } from './authorization.js';
import { createWsGateway } from './gateway.js';

export { createWsGateway } from './gateway.js';
export type { WsGateway, WsGatewayOptions } from './gateway.js';

/**
 * Minimal validated env read (no zod dep — plain checks, monolith-style fatal).
 * Vars: DATABASE_URL, PORT, REDIS_URL, KAFKA_BROKER (optional),
 * KAFKA_CONSUMER_GROUP_ID, WS_ALLOWED_ORIGINS (comma-separated; default localhost dev ports).
 */
interface WsEnv {
  port: number;
  redisUrl: string;
  kafkaBroker: string | undefined;
  kafkaConsumerGroupId: string | undefined;
  allowedOrigins: string[] | undefined;
}

function readEnv(): WsEnv {
  // WS_PORT wins so a shared shell/.env PORT (meant for the monolith) can't
  // collide with the gateway's default 3001 under `pnpm eco dev`.
  const portRaw = process.env['WS_PORT'] ?? process.env['PORT'] ?? '3001';
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    logger.fatal({ port: portRaw }, 'PORT must be an integer 1–65535');
    process.exit(1);
  }

  if (!process.env['DATABASE_URL']) {
    logger.fatal({}, 'DATABASE_URL is required for live WebSocket entitlement checks');
    process.exit(1);
  }

  const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
  const kafkaBroker = process.env['KAFKA_BROKER'] ? process.env['KAFKA_BROKER'] : undefined;
  const kafkaConsumerGroupId = process.env['KAFKA_CONSUMER_GROUP_ID'];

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

  return { port, redisUrl, kafkaBroker, kafkaConsumerGroupId, allowedOrigins };
}

const env = readEnv();

// Two connections: a subscriber-mode client rejects PUBLISH, so pub and sub are separate (as in the monolith).
const pub = new Redis(env.redisUrl);
const sub = new Redis(env.redisUrl);

const sessionKv = {
  get: (k: string) => pub.get(k),
  set: (k: string, v: string, ttlSec: number) => pub.set(k, v, 'EX', ttlSec),
  del: (k: string) => pub.del(k),
};

const entitlementReader = {
  getSessionRecord: (id: string) => pub.get(sessionKey(id)),
  isSessionRevoked: async (jti: string) => (await pub.get(`${SESSION_REVOKED_PREFIX}${jti}`)) !== null,
  findUser: (id: string) =>
    prisma.user.findUnique({ where: { id }, select: { role: true, deletedAt: true } }),
  hasActiveStaffAssignment: async (userId: string, role: string, storeId: string) =>
    Boolean(await prisma.staff.findFirst({
      where: { userId, role, storeId, active: true },
      select: { id: true },
    })),
  ownsStore: async (userId: string, storeId: string) =>
    Boolean(await prisma.store.findFirst({
      where: { id: storeId, partnerId: userId },
      select: { id: true },
    })),
};

const gw = createWsGateway({
  redis: pub,
  subscriber: sub,
  kafkaBrokers: env.kafkaBroker ? [env.kafkaBroker] : undefined,
  kafkaConsumerGroupId: env.kafkaConsumerGroupId,
  allowedOrigins: env.allowedOrigins,
  verifyToken: (token: string) => resolveSession(sessionKv, token),
  authorizeConnection: (user) => isConnectionAuthorized(user, entitlementReader),
  authorizationCheckMs: 3_000,
  authorizationTimeoutMs: 1_500,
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
      await Promise.allSettled([prisma.$disconnect(), pub.quit(), sub.quit()]);
      process.exit(0);
    })();
  });
}