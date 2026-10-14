import { describe, it, expect, vi } from 'vitest';
import { createOfflineQueue } from './offline-queue.js';
describe('createOfflineQueue', () => {
    it('flushes queued actions in FIFO order', async () => {
        const sent = [];
        const q = createOfflineQueue({ send: async (a) => void sent.push(a) });
        q.enqueue('a');
        q.enqueue('b');
        q.enqueue('c');
        const res = await q.flush();
        expect(sent).toEqual(['a', 'b', 'c']);
        expect(res).toEqual({ sent: 3, pending: 0 });
    });
    it('keeps the queue and stops at the first failure (order preserved)', async () => {
        const attempts = [];
        let failNext = true;
        const q = createOfflineQueue({
            send: async (a) => {
                attempts.push(a);
                if (failNext && a === 'b')
                    throw new Error('offline');
            },
        });
        q.enqueue('a');
        q.enqueue('b');
        q.enqueue('c');
        const res = await q.flush();
        expect(res).toEqual({ sent: 1, pending: 2 });
        expect(attempts).toEqual(['a', 'b']);
        failNext = false;
        const retry = await q.flush();
        expect(retry).toEqual({ sent: 2, pending: 0 });
        expect(attempts).toEqual(['a', 'b', 'b', 'c']);
    });
    it('drops non-retryable poison but keeps the rest', async () => {
        const sent = [];
        const q = createOfflineQueue({
            send: async (a) => {
                if (a === 'bad')
                    throw new Error('validation');
                sent.push(a);
            },
            isRetryable: (e) => e.message !== 'validation',
        });
        q.enqueue('bad');
        q.enqueue('good');
        const res = await q.flush();
        expect(res).toEqual({ sent: 1, pending: 0 });
        expect(sent).toEqual(['good']);
    });
    it('caps the queue (oldest dropped) and reports size changes', () => {
        const sizes = [];
        const q = createOfflineQueue({ send: async () => { }, maxSize: 2, onChange: (n) => sizes.push(n) });
        q.enqueue('a');
        q.enqueue('b');
        q.enqueue('c');
        expect(q.size()).toBe(2);
        expect(sizes).toEqual([1, 2, 2]);
    });
    it('concurrent flush calls do not double-send', async () => {
        const send = vi.fn().mockResolvedValue(undefined);
        const q = createOfflineQueue({ send });
        q.enqueue('a');
        await Promise.all([q.flush(), q.flush()]);
        expect(send).toHaveBeenCalledTimes(1);
    });
});
//# sourceMappingURL=offline-queue.test.js.map