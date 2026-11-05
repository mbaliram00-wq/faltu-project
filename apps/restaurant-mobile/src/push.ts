/**
 * New-order push (P2): native FCM/APNs device-token registration + order listeners.
 * Registration is retried when the app returns to the foreground and whenever
 * Expo reports a token rotation. The backend upsert is idempotent per user/token.
 *
 * Degraded modes — the board stays usable through the foreground ringer,
 * WebSocket updates and resume/reconnect reconciliation:
 * - permission denied          → no push, foreground ringer remains available
 * - simulator / web            → no native device token
 * - native build without FCM   → token fetch throws
 * - registration network error  → retry on next foreground
 * - token rotated by OS         → immediately upsert the replacement token
 */
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export type PushSetup = 'registered' | 'denied' | 'unavailable' | 'error';
export type DeviceTokenRegistrar = (token: string, platform?: string) => Promise<unknown>;

const ORDER_CHANNEL = 'orders';

function hasNotificationPermission(response: unknown): boolean {
  if (typeof response !== 'object' || response === null) return false;
  const value = response as Record<string, unknown>;
  return value['granted'] === true || value['status'] === 'granted';
}

function tokenValue(token: unknown): string {
  if (typeof token === 'string') return token.trim();
  if (typeof token !== 'object' || token === null) return '';
  const data = (token as Record<string, unknown>)['data'];
  return typeof data === 'string' ? data.trim() : '';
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

async function registerCurrentDeviceToken(
  register: DeviceTokenRegistrar,
  requestPermission: boolean,
): Promise<PushSetup> {
  try {
    if (!Device.isDevice) return 'unavailable';

    // Android 13+ requires a channel before the permission prompt/token request.
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ORDER_CHANNEL, {
        name: 'New orders',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }

    let granted = hasNotificationPermission(await Notifications.getPermissionsAsync());
    if (!granted && requestPermission) {
      granted = hasNotificationPermission(await Notifications.requestPermissionsAsync());
    }
    if (!granted) return 'denied';

    const token = await Notifications.getDevicePushTokenAsync();
    const value = tokenValue(token);
    if (!value) return 'error';
    await register(value, Platform.OS);
    return 'registered';
  } catch {
    return 'error';
  }
}

/** First registration may request permission; call only after authentication. */
export function registerForPush(register: DeviceTokenRegistrar): Promise<PushSetup> {
  return registerCurrentDeviceToken(register, true);
}

/**
 * Retry an existing registration without showing a new permission prompt.
 * Call on foreground/resume so temporary network failures and app restarts
 * cannot leave an old or missing registration indefinitely.
 */
export function refreshPushRegistration(register: DeviceTokenRegistrar): Promise<PushSetup> {
  return registerCurrentDeviceToken(register, false);
}

/**
 * Persist native token rotations immediately. Duplicate values are suppressed
 * after a successful upsert; failed writes remain retryable on app resume.
 */
export function subscribeToPushTokenChanges(
  register: DeviceTokenRegistrar,
  onStatus?: (status: PushSetup) => void,
  onToken?: (token: string) => void,
): () => void {
  let active = true;
  let registering = false;
  let registeringToken = '';
  let lastRegisteredToken = '';
  let queuedToken = '';

  const drainQueuedToken = async () => {
    if (registering) return;
    registering = true;
    try {
      while (active && queuedToken) {
        const value = queuedToken;
        queuedToken = '';
        if (value === lastRegisteredToken) continue;

        registeringToken = value;
        try {
          await register(value, Platform.OS);
          if (!active) return;
          lastRegisteredToken = value;
          onStatus?.('registered');
        } catch {
          if (active) onStatus?.('error');
          // Do not spin on a failed write. A repeated token event or foreground
          // refresh is the retry trigger.
        } finally {
          registeringToken = '';
        }
      }
    } finally {
      registering = false;
      if (active && queuedToken) void drainQueuedToken();
    }
  };

  const subscription = Notifications.addPushTokenListener((token) => {
    const value = tokenValue(token);
    if (!value || value === lastRegisteredToken || value === registeringToken) return;
    onToken?.(value);
    queuedToken = value;
    void drainQueuedToken();
  });

  return () => {
    active = false;
    subscription.remove();
  };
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
