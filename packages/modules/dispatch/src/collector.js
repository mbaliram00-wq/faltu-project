export function createBatchCollector(deps) {
    const windowMs = deps.windowMs ?? 500;
    const now = deps.now ?? Date.now;
    let peakOverride = null;
    let pending = [];
    let timer = null;
    let lastFlushAt = null;
    let lastFlushCount = 0;
    async function isPeak() {
        if (peakOverride !== null)
            return peakOverride;
        return Boolean(await deps.isPeak());
    }
    function scheduleFlush() {
        if (timer)
            return;
        timer = setTimeout(() => {
            timer = null;
            void flush();
        }, windowMs);
    }
    async function flush() {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        const batch = pending;
        pending = [];
        if (batch.length === 0) {
            lastFlushAt = new Date(now()).toISOString();
            lastFlushCount = 0;
            return { assigned: 0 };
        }
        await deps.solve(batch);
        lastFlushAt = new Date(now()).toISOString();
        lastFlushCount = batch.length;
        return { assigned: batch.length };
    }
    return {
        async enqueue(job) {
            if (!(await isPeak())) {
                await deps.solve([job]);
                return;
            }
            pending.push(job);
            scheduleFlush();
        },
        flush,
        async status() {
            return {
                peak: await isPeak(),
                pending: pending.length,
                windowMs,
                lastFlushAt,
                lastFlushCount,
            };
        },
        setPeakOverride(peak) {
            peakOverride = peak;
            if (peak === false && pending.length > 0) {
                void flush();
            }
        },
    };
}
//# sourceMappingURL=collector.js.map