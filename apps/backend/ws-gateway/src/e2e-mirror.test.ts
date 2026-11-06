import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import WebSocket from 'ws';
import type { AddressInfo } from 'node:net';
import { createWsGateway } from './gateway.js';
import type { AuthPayload } from '@faltu/utils/auth';
import { createBusProducer, BUS_TOPIC } from '@faltu/modules/event-bus';

const brokers = process.env['KAFKA_BROKER']?.split(',');
const redisUrl = process.env['REDIS_URL'];
const E2E_USER_ID = 'e2e-mirror-user';
const E2E_TOKEN = 'dummy-session-token';

/**
 * Live e2e (roadmap 126): Kafka mirror → gateway consumer → fanout → ws client.
 * Self-contained: own gateway on an ephemeral port, unique consumer group.
 * Requires redpanda + redis running (docker compose up --profile platform). Skipped otherwise.
 */
describe.skipIf(!brokers || !redisUrl)('e2e Kafka mirror', () => {
  let gw: ReturnType<typeof createWsGateway>;
  let port: number;
  let pub: Redis;
  let sub: Redis;

  beforeAll(async () => {
    process.env['KAFKA_CONSUMER_GROUP_ID'] = `e2e-mirror-${Date.now()}`;
    pub = new Redis(redisUrl!);
    sub = new Redis(redisUrl!);
    gw = createWsGateway({
      redis: pub,
      subscriber: sub,
      verifyToken: async (token) => token === E2E_TOKEN ? ({
        sub: E2E_USER_ID,
        role: 'buyer',
        sessionId: 'e2e-mirror-session',
        jti: 'e2e-mirror-family',
      } as AuthPayload) : null,
      authorizeConnection: async (user) =>
        user.sub === E2E_USER_ID && user.role === 'buyer',
      kafkaBrokers: brokers,
    });
    await new Promise<void>((resolve) => gw.server.listen(0, resolve));
    port = (gw.server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await gw.close();
    pub.disconnect();
    sub.disconnect();
  });

  it('delivers a bus event to a subscribed ws client', async () => {
    const userId = E2E_USER_ID;
    const token = E2E_TOKEN;
    const ws = new WebSocket(`ws://localhost:${port}?token=${encodeURIComponent(token)}`);
    const connected = new Promise<void>((resolve, reject) => {
      ws.on('message', (m) => {
        if (JSON.parse(m.toString()).type === 'connected') resolve();
      });
      ws.on('error', reject);
      setTimeout(() => reject(new Error('ws connect timeout')), 5000);
    });
    ws.on('open', () => ws.send(JSON.stringify({ type: 'subscribe', channel: `user:${userId}` })));
    await connected;

    const event = new Promise((resolve, reject) => {
      ws.on('message', (m) => {
        const msg = JSON.parse(m.toString());
        if (msg.type !== 'connected') resolve(msg);
      });
      setTimeout(() => reject(new Error('event timeout')), 10000);
    });

    // Fresh group joins in ~1s; retries cover the join race.
    const producer = createBusProducer(brokers!, 'e2e-test-producer');
    for (let i = 0; i < 5; i++) {
      await producer.publish(BUS_TOPIC, { channel: `user:${userId}`, event: 'e2e.mirror', data: { ok: true } });
      const got = await Promise.race([event, new Promise((r) => setTimeout(() => r('retry'), 2000))]);
      if (got !== 'retry') {
        expect(got).toEqual({ channel: `user:${userId}`, event: 'e2e.mirror', data: { ok: true } });
        ws.close();
        await producer.close();
        return;
      }
    }
    ws.close();
    await producer.close();
    throw new Error('event never delivered');
  });
});