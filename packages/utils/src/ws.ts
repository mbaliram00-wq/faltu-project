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
  /** Channel to subscribe; default `ops:orders` (role-gated at the gateway). */
  channel?: string;
  onEvent: (event: string, data: unknown) => void;
  /** Reconnect delay after an unexpected close. Default 5000ms. */
  reconnectMs?: number;
  /** Injectable for tests. */
  socketCtor?: unknown;
}

export interface OpsSocket {
  close(): void;
}

interface SocketLike {
  send(data: string): unknown;
  close(): unknown;
  addEventListener(type: string, fn: (ev: { data?: unknown }) => void): unknown;
}

/** Live channel subscription with auto-reconnect. No-op without a token. */
export function connectOpsSocket(opts: OpsSocketOpts): OpsSocket {
  const Ctor = (opts.socketCtor ?? WebSocket) as new (url: string) => SocketLike;
  let closed = false;
  let sock: SocketLike | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function open(): void {
    const token = opts.getToken();
    if (closed || !token) return;
    const s = new Ctor(`${opts.url}?token=${encodeURIComponent(token)}`);
    sock = s;
    s.addEventListener('open', () => {
      s.send(JSON.stringify({ type: 'subscribe', channel: opts.channel ?? 'ops:orders' }));
    });
    s.addEventListener('message', (ev) => {
      let msg: unknown;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      const m = msg as { event?: string; data?: unknown };
      if (typeof m.event === 'string') opts.onEvent(m.event, m.data);
    });
    s.addEventListener('close', () => {
      if (sock === s) sock = null;
      if (!closed && opts.reconnectMs !== 0) {
        timer = setTimeout(open, opts.reconnectMs ?? 5_000);
      }
    });
  }

  open();
  return {
    close(): void {
      closed = true;
      if (timer) clearTimeout(timer);
      sock?.close();
    },
  };
}
