/**
 * Offline action queue. A rider in a dead zone must not lose a transition:
 * the tap is recorded, the UI says "pending sync", and the queue replays in
 * order once the network (or a WS reconnect) comes back. The server's status
 * transitions are version-CAS'd and idempotent per target state, so a replay
 * after a timeout that actually landed is safe.
 */
let seq = 0;
export function createOfflineQueue(options) {
    const now = options.now ?? Date.now;
    const maxSize = options.maxSize ?? 20;
    let items = [];
    let flushing = false;
    function notify() {
        options.onChange?.(items.length);
    }
    return {
        enqueue(action) {
            items.push({ id: `q${++seq}`, action, queuedAt: now() });
            if (items.length > maxSize)
                items = items.slice(items.length - maxSize);
            notify();
        },
        async flush() {
            if (flushing)
                return { sent: 0, pending: items.length };
            flushing = true;
            let sent = 0;
            try {
                while (items.length > 0) {
                    const head = items[0];
                    try {
                        await options.send(head.action);
                    }
                    catch (err) {
                        if (options.isRetryable && !options.isRetryable(err)) {
                            items = items.slice(1); // drop poison, keep the rest
                            notify();
                            continue;
                        }
                        break; // still offline — stop, keep order
                    }
                    items = items.slice(1);
                    sent += 1;
                    notify();
                }
            }
            finally {
                flushing = false;
            }
            return { sent, pending: items.length };
        },
        size: () => items.length,
        clear() {
            items = [];
            notify();
        },
    };
}
//# sourceMappingURL=offline-queue.js.map