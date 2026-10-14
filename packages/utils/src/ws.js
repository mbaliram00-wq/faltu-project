/**
 * Shared live-push socket for ops consoles (S2.24): subscribe to a
 * ws-gateway channel and refresh on events, with reconnect. Replaces the
 * 30s polling loops; callers keep a slow reconciliation poll as a safety
 * net. Framework-free — WebSocket constructor injectable for tests.
 */
/** Live channel subscription with auto-reconnect. No-op without a token. */
export function connectOpsSocket(opts) {
    const Ctor = (opts.socketCtor ?? WebSocket);
    let closed = false;
    let sock = null;
    let timer = null;
    let attempt = 0;
    function open() {
        const token = opts.getToken();
        if (closed || !token)
            return;
        const channel = opts.getChannel?.() ?? 'ops:orders';
        const s = new Ctor(`${opts.url}?token=${encodeURIComponent(token)}`);
        sock = s;
        s.addEventListener('open', () => {
            attempt = 0; // healthy connection resets the backoff ladder
            s.send(JSON.stringify({ type: 'subscribe', channel }));
            opts.onStatus?.('open');
        });
        s.addEventListener('message', (ev) => {
            let msg;
            try {
                msg = JSON.parse(String(ev.data));
            }
            catch {
                return;
            }
            const m = msg;
            if (typeof m.event === 'string')
                opts.onEvent(m.event, m.data);
        });
        s.addEventListener('close', (ev) => {
            if (sock === s)
                sock = null;
            opts.onStatus?.('closed', { code: ev.code, reason: ev.reason });
            if (!closed && opts.reconnectMs !== 0) {
                // Exponential backoff + jitter — a gateway restart must not stampede
                // every console into a synchronized retry loop.
                const base = opts.reconnectMs ?? 5_000;
                const delay = Math.min(base * 2 ** attempt, 60_000) + Math.random() * base * 0.3;
                attempt += 1;
                timer = setTimeout(open, delay);
            }
        });
    }
    open();
    return {
        close() {
            closed = true;
            if (timer)
                clearTimeout(timer);
            sock?.close();
        },
    };
}
//# sourceMappingURL=ws.js.map