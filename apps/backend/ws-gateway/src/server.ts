import { WebSocketServer, type WebSocket } from 'ws';
import { Redis } from 'ioredis';

const PORT = parseInt(process.env['PORT'] ?? '3001', 10);
const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
const pub = new Redis(redisUrl);
const sub = new Redis(redisUrl);

const wss = new WebSocketServer({ port: PORT });

interface Subscription {
  userId: string;
  channels: Set<string>;
  ws: WebSocket;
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

wss.on('connection', (ws, req) => {
  const userId = parseUserId(req.url ?? '');
  if (!userId) {
    ws.close(4001, 'missing userId');
    return;
  }

  const subState: Subscription = { userId, channels: new Set(), ws };

  ws.on('message', (event) => {
    const msg = JSON.parse(event.toString());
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

interface EventPayload {
  channel: string;
  event: string;
  data: unknown;
}

export function broadcast(payload: EventPayload): void {
  void pub.publish('ws:broadcast', JSON.stringify(payload));
  for (const s of subs.values()) {
    if (s.channels.has(payload.channel)) {
      s.ws.send(JSON.stringify(payload));
    }
  }
}

export function sendToUser(userId: string, payload: EventPayload): void {
  const s = subs.get(userId);
  if (s) s.ws.send(JSON.stringify(payload));
}

console.log(`ws-gateway :${PORT}`);
