import { Redis } from 'ioredis';
import { logger } from '@faltu/utils/logger';
import { createWsGateway } from './gateway.js';

export { createWsGateway } from './gateway.js';
export type { WsGateway, WsGatewayOptions } from './gateway.js';

const PORT = parseInt(process.env['PORT'] ?? '3001', 10);
const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';

const secret = process.env['JWT_SECRET'];
if (!secret || secret === '<your-jwt-secret>') {
  logger.fatal({}, 'JWT_SECRET must be set (≥32 chars) — ws-gateway authenticates every client with it');
  process.exit(1);
}

// Two connections: a subscriber-mode client rejects PUBLISH, so pub and sub are separate (as in the monolith).
const pub = new Redis(redisUrl);
const sub = new Redis(redisUrl);

const gw = createWsGateway({
  redis: pub,
  subscriber: sub,
  kafkaBrokers: process.env['KAFKA_BROKER'] ? [process.env['KAFKA_BROKER']] : undefined,
});

gw.server.listen(PORT, () => {
  logger.info({ port: PORT }, 'ws-gateway started');
});

// Graceful shutdown: close ws server + Kafka consumers so the consumer group
// leaves cleanly (stale members delay the next rebalance by sessionTimeout).
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void (async () => {
      await Promise.race([gw.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
      void pub.quit();
      void sub.quit();
      process.exit(0);
    })();
  });
}
