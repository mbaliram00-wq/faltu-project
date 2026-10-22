import { recordNotification } from './store.js';
import type { BusEvents } from './store.js';
import { deliverChannels, type ChannelProvider } from './providers.js';
import type { CreateNotificationInput, NotificationRecord } from './types.js';
import { OPS_ORDERS_CHANNEL, userChannel } from '@faltu/utils/ws-channels';

export interface NotifierDeps {
  /** ws mirror (monolith bcast over bus producer). */
  broadcast(channel: string, event: string, data: unknown): Promise<void>;
  resolveProviders(userId: string): Promise<ChannelProvider[]>;
  /** Redis NX adapter for the 24h delivered-dedupe. */
  setNx(key: string, value: string, ttlSec: number): Promise<boolean>;
  /**
   * Channel-send retry budget: one extra attempt for transient failures by
   * default (network drop / 5xx / 429). Permanent errors are never retried.
   */
  retry?: { attempts?: number; delayMs?: number };
  busEvents?: BusEvents;
  observeDuration?(metric: string, labels: Record<string, string>, seconds: number): void;
  onError?(err: unknown, ctx: { userId: string; event: string }): void;
}

export interface NotifyInput {
  userId: string;
  type: CreateNotificationInput['type'];
  title: string;
  body: string;
  /** Durable inbox payload (recordNotification.data). */
  data?: Record<string, unknown>;
  /** Channel-send payload (deliverChannels.input.data) — kept SEPARATE from data; call sites pass slim shapes like { orderId }. */
  deliverData?: Record<string, unknown>;
  priority?: 'high';
  /** WS event name, e.g. 'order.status'. */
  event: string;
  /** User-channel payload; notificationId is merged in automatically. */
  wsData?: Record<string, unknown>;
  /** Ops-channel payload — OMIT to skip the ops:orders mirror entirely. */
  opsData?: Record<string, unknown>;
  /**
   * Write the durable inbox record + push/SMS/email channels. Default true.
   * Set false to skip inbox+channels but still broadcast WebSocket mirrors
   * (buyer app polls the timeline, so a socket-only status is fine).
   */
  inbox?: boolean;
  /** Per-call error override; falls back to deps.onError. */
  onError?(err: unknown): void;
}

/**
 * Fan-out composite: durable inbox → channel delivery → ws mirrors, one
 * best-effort chain (single swallow-style try/catch). Collapses the
 * record→deliver→bcast pattern repeated across monolith composition roots.
 */
export function createNotifier(deps: NotifierDeps): (input: NotifyInput) => Promise<NotificationRecord | null> {
  return async (input) => {
    try {
      const inbox = input.inbox !== false;
      let notif: NotificationRecord | null = null;
      if (inbox) {
        notif = await recordNotification(
          {
            userId: input.userId,
            type: input.type,
            title: input.title,
            body: input.body,
            data: input.data,
          },
          { busEvents: deps.busEvents },
        );
        await deliverChannels(
          {
            userId: input.userId,
            title: notif.title ?? input.title,
            body: notif.body,
            data: input.deliverData ?? {},
            ...(input.priority ? { priority: input.priority } : {}),
          },
          await deps.resolveProviders(input.userId),
          { key: notif.id, kv: { setNx: deps.setNx } },
          // Default: one bounded retry for transient failures.
          { attempts: deps.retry?.attempts ?? 1, delayMs: deps.retry?.delayMs ?? 500 },
        );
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
    } catch (err) {
      (input.onError ?? deps.onError)?.(err, { userId: input.userId, event: input.event });
      return null;
    }
  };
}
