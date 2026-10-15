import { describe, expect, it, vi } from 'vitest';
import { createNotifier } from './notify.js';
vi.mock('./store.js', () => ({
    recordNotification: vi.fn(async () => ({
        id: 'notif-1',
        userId: 'user-1',
        type: 'ORDER_STATUS',
        title: 'Test title',
        body: 'Test body',
        data: { orderId: 'order-1' },
        createdAt: new Date().toISOString(),
        read: false,
    })),
}));
import { recordNotification } from './store.js';
const recordNotificationMock = vi.mocked(recordNotification);
function makeNotif(overrides = {}) {
    return {
        id: 'notif-1',
        userId: 'user-1',
        type: 'ORDER_STATUS',
        title: 'Test title',
        body: 'Test body',
        data: {},
        createdAt: new Date().toISOString(),
        read: false,
        ...overrides,
    };
}
function fakeDeps() {
    return {
        broadcast: vi.fn(async (_channel, _event, _data) => { }),
        resolveProviders: vi.fn(async () => [
            { channel: 'push', send: async () => ({ channel: 'push', ok: true }) },
        ]),
        setNx: vi.fn(async () => true),
        observeDuration: vi.fn(),
    };
}
const baseInput = {
    userId: 'user-1',
    type: 'ORDER_STATUS',
    title: 'Test title',
    body: 'Test body',
    event: 'order.status',
};
describe('createNotifier', () => {
    it('happy path: record → deliver (dedupe key = notif.id, setNx via kv) → user bcast with notificationId → ops bcast exact payload', async () => {
        const notif = makeNotif({ id: 'notif-42' });
        recordNotificationMock.mockResolvedValueOnce(notif);
        const deps = fakeDeps();
        const notify = createNotifier({ ...deps });
        const result = await notify({
            ...baseInput,
            wsData: { orderId: 'order-1' },
            opsData: { orderId: 'order-1', from: 'A', to: 'B' },
        });
        expect(result).toEqual(notif);
        expect(deps.setNx).toHaveBeenCalledWith('faltu:notif:delivered:notif-42', '1', 24 * 3600);
        expect(deps.broadcast).toHaveBeenCalledTimes(2);
        expect(deps.broadcast).toHaveBeenNthCalledWith(1, 'user:user-1', 'order.status', {
            orderId: 'order-1',
            notificationId: 'notif-42',
        });
        // opsData passed through EXACTLY — no notificationId injected
        expect(deps.broadcast).toHaveBeenNthCalledWith(2, 'ops:orders', 'order.status', {
            orderId: 'order-1',
            from: 'A',
            to: 'B',
        });
        expect(deps.observeDuration).toHaveBeenCalledWith('ws_broadcast_duration_seconds', { event: 'order.status' }, expect.any(Number));
    });
    it('opsData omitted → only the user-channel broadcast fires', async () => {
        const deps = fakeDeps();
        const notify = createNotifier({ ...deps });
        await notify({ ...baseInput, wsData: { orderId: 'o' } });
        expect(deps.broadcast).toHaveBeenCalledTimes(1);
        expect(deps.broadcast).toHaveBeenCalledWith('user:user-1', 'order.status', expect.objectContaining({ notificationId: 'notif-1' }));
    });
    it('priority reaches channel send input; absent → no priority key', async () => {
        let sent;
        const highProvider = {
            channel: 'push',
            send: async (input) => {
                sent = input;
                return { channel: 'push', ok: true };
            },
        };
        const deps = fakeDeps();
        deps.resolveProviders.mockResolvedValue([highProvider]);
        const notify = createNotifier({ ...deps });
        await notify({ ...baseInput, priority: 'high' });
        expect(sent).toMatchObject({ priority: 'high' });
        sent = undefined;
        await notify({ ...baseInput });
        expect(sent && typeof sent === 'object' && 'priority' in sent).toBe(false);
    });
    it('data vs deliverData separation: durable inbox and channel payloads stay distinct', async () => {
        const notif = makeNotif();
        recordNotificationMock.mockResolvedValueOnce(notif);
        const deps = fakeDeps();
        let sent;
        deps.resolveProviders.mockResolvedValue([
            {
                channel: 'push',
                send: async (input) => {
                    sent = input;
                    return { channel: 'push', ok: true };
                },
            },
        ]);
        const notify = createNotifier({ ...deps });
        const data = { orderId: 'order-1', extra: 'inbox-only' };
        const deliverData = { orderId: 'order-1' };
        await notify({ ...baseInput, data, deliverData });
        expect(recordNotificationMock).toHaveBeenCalledWith({ userId: 'user-1', type: 'ORDER_STATUS', title: 'Test title', body: 'Test body', data }, expect.anything());
        expect(sent).toMatchObject({ userId: 'user-1', body: notif.body, data: deliverData });
    });
    it('broadcast rejection → onError(err, ctx) called, resolves null, never throws', async () => {
        const boom = new Error('redis down');
        const deps = fakeDeps();
        deps.broadcast.mockRejectedValueOnce(boom);
        const onError = vi.fn();
        const notify = createNotifier({ ...deps, onError });
        const result = await notify({ ...baseInput, opsData: { orderId: 'o' }, wsData: {} });
        expect(result).toBeNull();
        expect(onError).toHaveBeenCalledWith(boom, { userId: 'user-1', event: 'order.status' });
    });
    it('per-call onError overrides deps.onError', async () => {
        const boom = new Error('nope');
        const deps = fakeDeps();
        deps.broadcast.mockRejectedValueOnce(boom);
        const depsOnError = vi.fn();
        const callOnError = vi.fn();
        const notify = createNotifier({ ...deps, onError: depsOnError });
        const result = await notify({ ...baseInput, onError: callOnError });
        expect(result).toBeNull();
        expect(callOnError).toHaveBeenCalledOnce();
        expect(depsOnError).not.toHaveBeenCalled();
    });
    it('passes busEvents through to recordNotification and userId to resolveProviders', async () => {
        const busEvents = { emit: vi.fn(async () => { }) };
        const deps = { ...fakeDeps(), busEvents };
        await createNotifier(deps)({ ...baseInput, title: 'T', body: 'B' });
        expect(recordNotificationMock).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), { busEvents });
        expect(deps.resolveProviders).toHaveBeenCalledWith('user-1');
    });
    it('record rejection routes to onError and resolves null (no throw)', async () => {
        const boom = new Error('db down');
        recordNotificationMock.mockRejectedValueOnce(boom);
        const onError = vi.fn();
        const depsOnError = vi.fn();
        const deps = { ...fakeDeps(), onError: depsOnError };
        const out = await createNotifier(deps)({ ...baseInput, title: 'T', body: 'B', onError });
        expect(out).toBeNull();
        expect(onError).toHaveBeenCalledWith(boom, { userId: 'user-1', event: 'order.status' });
        expect(depsOnError).not.toHaveBeenCalled(); // per-call wins over deps
        expect(deps.broadcast).not.toHaveBeenCalled();
    });
});
//# sourceMappingURL=notify.test.js.map