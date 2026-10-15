import { recordNotification } from './store.js';
import { deliverChannels } from './providers.js';
import { OPS_ORDERS_CHANNEL, userChannel } from '@faltu/utils/ws-channels';
/**
 * Fan-out composite: durable inbox → channel delivery → ws mirrors, one
 * best-effort chain (single swallow-style try/catch). Collapses the
 * record→deliver→bcast pattern repeated across monolith composition roots.
 */
export function createNotifier(deps) {
    return async (input) => {
        try {
            const inbox = input.inbox !== false;
            let notif = null;
            if (inbox) {
                notif = await recordNotification({
                    userId: input.userId,
                    type: input.type,
                    title: input.title,
                    body: input.body,
                    data: input.data,
                }, { busEvents: deps.busEvents });
                await deliverChannels({
                    userId: input.userId,
                    title: notif.title ?? input.title,
                    body: notif.body,
                    data: input.deliverData ?? {},
                    ...(input.priority ? { priority: input.priority } : {}),
                }, await deps.resolveProviders(input.userId), { key: notif.id, kv: { setNx: deps.setNx } });
            }
            const wsStart = Date.now();
            await deps.broadcast(userChannel(input.userId), input.event, {
                ...input.wsData,
                ...(inbox && notif ? { notificationId: notif.id } : {}),
            });
            if (input.opsData !== undefined) {
                await deps.broadcast(OPS_ORDERS_CHANNEL, input.event, input.opsData);
            }
            deps.observeDuration?.('ws_broadcast_duration_seconds', { event: input.event }, (Date.now() - wsStart) / 1000);
            return notif;
        }
        catch (err) {
            (input.onError ?? deps.onError)?.(err, { userId: input.userId, event: input.event });
            return null;
        }
    };
}
//# sourceMappingURL=notify.js.map