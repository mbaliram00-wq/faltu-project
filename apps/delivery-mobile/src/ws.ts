/**
 * Rider realtime socket (ws-gateway). One connection per session, subscribed
 * to the rider's own `user:{id}` channel. Events are a hint to refetch — the
 * server stays the source of truth; polling remains the fallback when the
 * socket cannot connect (offline, gateway down).
 */

export type SocketStatus = 'connecting' | 'open' | 'closed';

export interface RiderSocketOptions {
  url: string;
  token: string;
  channel: string;
  onEvent?: (event: string, data: Record<string, unknown>) => void;
  onStatus?: (status: SocketStatus) => void;
  /** Backoff schedule in ms; last value repeats. */
  backoffMs?: number[];
}

export interface RiderSocket {
  close(): void;
}

const DEFAULT_BACKOFF = [1_000, 2_000, 5_000, 10_000, 30_000];

export function createRiderSocket(options: RiderSocketOptions): RiderSocket {
  const backoff = options.backoffMs ?? DEFAULT_BACKOFF;
  let ws: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const setStatus = (s: SocketStatus) => options.onStatus?.(s);

  function connect(): void {
    if (closed) return;
    setStatus('connecting');
    let socket: WebSocket;
    try {
      // Token rides as a subprotocol (`faltu-auth,<token>`) — kept out of
      // proxy/LB URL logs; the gateway falls back to ?token= for older clients.
      socket = new WebSocket(options.url, ['faltu-auth', options.token]);
    } catch {
      scheduleRetry();
      return;
    }
    ws = socket;
    socket.onopen = () => {
      attempt = 0;
      setStatus('open');
      try {
        socket.send(JSON.stringify({ type: 'subscribe', channel: options.channel }));
      } catch {
        /* the close handler will retry */
      }
    };
    socket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { type?: string; event?: string; data?: unknown };
        if (!msg.event) return;
        const data = (msg.data ?? {}) as Record<string, unknown>;
        options.onEvent?.(msg.event, data);
      } catch {
        /* ignore malformed frames */
      }
    };
    socket.onerror = () => {
      /* onclose follows */
    };
    socket.onclose = () => {
      ws = null;
      setStatus('closed');
      scheduleRetry();
    };
  }

  function scheduleRetry(): void {
    if (closed || retryTimer) return;
    const delay = backoff[Math.min(attempt, backoff.length - 1)]!;
    attempt += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, delay);
  }

  connect();

  return {
    close() {
      closed = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      try {
        ws?.close();
      } catch {
        /* already gone */
      }
      ws = null;
      setStatus('closed');
    },
  };
}
