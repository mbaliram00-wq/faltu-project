/**
 * New-order push (P2): FCM device-token registration + order listeners.
 * The token is handed to the backend (`PUT /notifications/devices`), which
 * fans out pushes through the notification module. Degraded modes — all keep
 * the board usable via the foreground ringer + resume/reconnect reconcile:
 * - permission denied            → no push, ringer still rings in-app
 * - simulator / web              → no device token (`unavailable`)
 * - native build without FCM     → token fetch throws (`error`)
 * - push dropped while offline   → next resume reloads the board
 */
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export type PushSetup = 'registered' | 'denied' | 'unavailable' | 'error';

const ORDER_CHANNEL = 'orders';

function hasNotificationPermission(response: unknown): boolean {
  if (typeof response !== 'object' || response === null) return false;
  const value = response as Record<string, unknown>;
  return value['granted'] === true || value['status'] === 'granted';
}

// Foreground banners are informational — the in-app ringer owns the sound.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function registerForPush(
  register: (token: string, platform?: string) => Promise<unknown>,
): Promise<PushSetup> {
  try {
    if (!Device.isDevice) return 'unavailable';
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ORDER_CHANNEL, {
        name: 'New orders',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    let granted = hasNotificationPermission(await Notifications.getPermissionsAsync());
    if (!granted) granted = hasNotificationPermission(await Notifications.requestPermissionsAsync());
    if (!granted) return 'denied';
    const token = await Notifications.getDevicePushTokenAsync();
    const value = typeof token === 'string' ? token : token.data;
    if (!value) return 'error';
    await register(value, Platform.OS);
    return 'registered';
  } catch {
    return 'error';
  }
}

export interface OrderPushEvent {
  /** Empty when the payload had no orderId — dedupe falls back to identifier. */
  orderId: string;
  identifier: string;
  source: 'received' | 'tapped';
}

function toEvent(n: Notifications.Notification, source: OrderPushEvent['source']): OrderPushEvent {
  const data = (n.request.content.data ?? {}) as Record<string, unknown>;
  return {
    orderId: typeof data['orderId'] === 'string' ? data['orderId'] : '',
    identifier: n.request.identifier,
    source,
  };
}

/** Forward foreground deliveries and taps; returns an unsubscribe. */
export function subscribeToOrderPush(onOrder: (e: OrderPushEvent) => void): () => void {
  const received = Notifications.addNotificationReceivedListener((n) => onOrder(toEvent(n, 'received')));
  const tapped = Notifications.addNotificationResponseReceivedListener((r) =>
    onOrder(toEvent(r.notification, 'tapped')),
  );
  return () => {
    received.remove();
    tapped.remove();
  };
}

/**
 * Cold start (app was terminated): a tap on the tray notification launched the
 * app. Response listeners do not fire for that session — read it once here.
 * Null when the app was opened normally.
 */
export async function initialOrderPush(): Promise<OrderPushEvent | null> {
  const resp = await Notifications.getLastNotificationResponseAsync();
  return resp ? toEvent(resp.notification, 'tapped') : null;
}
