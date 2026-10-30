/**
 * Shared live-push socket for ops consoles (S2.24): subscribe to a
 * ws-gateway channel and refresh on events, with reconnect. Replaces the
 * 30s polling loops; callers keep a slow reconciliation poll as a safety
 * net. Framework-free — WebSocket constructor injectable for tests.
 */

export interface OpsSocketOpts {
  /** ws-gateway base URL, e.g. ws://localhost:3001 */
  url: string;
  /** JWT getter — re-evaluated on every (re)connect so pasted tokens work. */
  getToken: () => string | null;
  /**
   * Channel getter — re-evaluated on every (re)connect (e.g. user:{sub}
   * after a token paste). Default `ops:orders`.
   */
  getChannel?: () => string | undefined;
  onEvent: (event: string, data: unknown) => void;
  /**
   * Connection lifecycle — lets a surface show LIVE vs RECONNECTING instead of
   * silently presenting stale data as current. Fires `open` on each successful
   * (re)connect and `closed` whenever the socket drops.
   */
  onStatus?: (status: 'open' | 'closed', detail?: { code?: number; reason?: string }) => void;
  /** Base reconnect delay; doubles per attempt, capped at 60s (+ jitter). Default 5000ms. */
  reconnectMs?: number;
  /** Injectable for tests. */
  socketCtor?: unknown;
}

export interface OpsSocket {
  /** Close the current socket and stop automatic reconnects. */
  close(): void;
  /** Force an immediate reconnect using the latest token and channel. */
  reconnect(): void;
}

interface SocketLike {
  send(data: string): unknown;
  close(): unknown;
  addEventListener(type: string, fn: (ev: { data?: unknown; code?: number; reason?: string }) => void): unknown;
}

/** Live channel subscription with auto-reconnect. No-op without a token. */
export function connectOpsSocket(opts: OpsSocketOpts): OpsSocket {
  const Ctor = (opts.socketCtor ?? WebSocket) as new (url: string) => SocketLike;
  let closed = false;
  let sock: SocketLike | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  // Invalidates event handlers from sockets superseded by an explicit reconnect.
  let generation = 0;

  function open(): void {
    const token = opts.getToken();
    if (closed || !token) return;
    const channel = opts.getChannel?.() ?? 'ops:orders';
    const socketGeneration = generation;
    // Token rides as a subprotocol so it never lands in proxy/LB URL logs.
    const s = new (Ctor as new (url: string, protocols?: string | string[]) => SocketLike)(opts.url, ['faltu-auth', token]);
    sock = s;
    s.addEventListener('open', () => {
      if (closed || generation !== socketGeneration) return;
      attempt = 0; // healthy connection resets the backoff ladder
      s.send(JSON.stringify({ type: 'subscribe', channel }));
      opts.onStatus?.('open');
    });
    s.addEventListener('message', (ev) => {
      if (closed || generation !== socketGeneration) return;
      let msg: unknown;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      const m = msg as { event?: string; data?: unknown };
      if (typeof m.event === 'string') opts.onEvent(m.event, m.data);
    });
    s.addEventListener('close', (ev) => {
      if (generation !== socketGeneration) return;
      if (sock === s) sock = null;
      opts.onStatus?.('closed', { code: ev.code, reason: ev.reason });
      if (!closed && sock === null && opts.reconnectMs !== 0) {
        // Exponential backoff + jitter — a gateway restart must not stampede
        // every console into a synchronized retry loop.
        const base = opts.reconnectMs ?? 5_000;
        const delay = Math.min(base * 2 ** attempt, 60_000) + Math.random() * base * 0.3;
        attempt += 1;
        timer = setTimeout(() => {
          timer = null;
          open();
        }, delay);
      }
    });
  }

  open();
  return {
    reconnect(): void {
      if (closed) return;
      generation += 1;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const previous = sock;
      sock = null;
      opts.onStatus?.('closed', { code: 1000, reason: 'reconnecting' });
      // Detach before close so a superseded socket cannot schedule a retry.
      previous?.close();
      open();
    },
    close(): void {
      closed = true;
      generation += 1;
      if (timer) clearTimeout(timer);
      timer = null;
      const current = sock;
      sock = null;
      current?.close();
    },
  };
}
