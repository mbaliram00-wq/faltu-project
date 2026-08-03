import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { Redis } from 'ioredis';
import { logger } from '@faltu/utils/logger';

const PORT = parseInt(process.env['PORT'] ?? '3001', 10);
const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
const pub = new Redis(redisUrl);
const sub = new Redis(redisUrl);

interface Subscription {
  userId: string;
  channels: Set<string>;
  ws: WebSocket;
}

interface EventPayload {
  channel: string;
  event: string;
  data: unknown;
}

const subs = new Map<string, Subscription>();

void sub.subscribe('ws:broadcast');

sub.on('message', (channel: string, message: string) => {
  if (channel !== 'ws:broadcast') return;
  const payload = JSON.parse(message) as EventPayload;
  for (const s of subs.values()) {
    if (s.channels.has(payload.channel)) {
      s.ws.send(JSON.stringify(payload));
    }
  }
});

const server = createServer((req, res) => {
  if (req.url === '/health' || req.url?.startsWith('/health?')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        connections: subs.size,
        uptime: String(process.uptime()),
      }),
    );
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }));
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  const userId = parseUserId(req.url ?? '');
  if (!userId) {
    ws.close(4001, 'missing userId');
    return;
  }

  const subState: Subscription = { userId, channels: new Set(), ws };

  ws.on('message', (event) => {
    const msg = JSON.parse(event.toString()) as { type?: string; channel?: string };
    if (msg.type === 'subscribe' && msg.channel) {
      subState.channels.add(msg.channel);
    }
    if (msg.type === 'unsubscribe' && msg.channel) {
      subState.channels.delete(msg.channel);
    }
  });

  ws.on('close', () => subs.delete(userId));
  subs.set(userId, subState);
  ws.send(JSON.stringify({ type: 'connected', userId }));
});

function parseUserId(url: string): string | null {
  const m = url.match(/[?&]userId=([^&]+)/);
  return m ? decodeURIComponent(m[1]!) : null;
}

export function broadcast(payload: EventPayload): void {
  void pub.publish('ws:broadcast', JSON.stringify(payload));
}

export function sendToUser(userId: string, payload: EventPayload): void {
  const s = subs.get(userId);
  if (s) s.ws.send(JSON.stringify(payload));
}

server.listen(PORT, () => {
  logger.info({ port: PORT }, 'ws-gateway started');
});
