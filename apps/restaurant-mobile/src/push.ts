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
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type PushSetup = 'registered' | 'denied' | 'unavailable' | 'error';
export type DeviceTokenRegistrar = (token: string, platform?: string) => Promise<unknown>;


const ORDER_CHANNEL = 'orders';
const DEVICE_TOKEN_KEY = 'faltu_partner_push_device_token';
const PENDING_LOGOUT_KEY = 'faltu_partner_pending_push_logouts';
const PENDING_LOGOUT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING_LOGOUTS = 5;

interface PendingPartnerLogout {
  accessToken: string;
  deviceToken: string | null;
  expiresAt: number;
}

/** Read the last native token even when the app is restarted before sign-out. */
export async function storedDevicePushToken(): Promise<string | null> {
  try {
    return (await SecureStore.getItemAsync(DEVICE_TOKEN_KEY)) || null;
  } catch {
    return null;
  }
}

async function rememberDevicePushToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(DEVICE_TOKEN_KEY, token);
  } catch {
    // Push may still register; logout cleanup remains best-effort on this device.
  }
}

/**
 * Persist logout before clearing local credentials. Access credentials are
 * retained only in SecureStore and expire from this queue after 24 hours.
 */
export async function queuePendingPartnerLogout(
  accessToken: string,
): Promise<void> {
  if (!accessToken) return;
  const deviceToken = await storedDevicePushToken();
  const now = Date.now();
  let pending: PendingPartnerLogout[] = [];
  try {
    const raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        pending = parsed.filter((item): item is PendingPartnerLogout =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as PendingPartnerLogout).accessToken === 'string' &&
          typeof (item as PendingPartnerLogout).expiresAt === 'number' &&
          (item as PendingPartnerLogout).expiresAt > now,
        );
      }
    }
  } catch {
    pending = [];
  }
  pending = pending.filter((item) => item.accessToken !== accessToken);
  pending.push({
    accessToken,
    deviceToken,
    expiresAt: now + PENDING_LOGOUT_TTL_MS,
  });
  await SecureStore.setItemAsync(
    PENDING_LOGOUT_KEY,
    JSON.stringify(pending.slice(-MAX_PENDING_LOGOUTS)),
  );
}

/**
 * Retry bounded logout/device-token revocations on boot, sign-in and resume.
 * A stale session's DELETE is scoped by the backend to its own userId, so a
 * retry cannot remove a token already transferred to the next account.
 */
export async function flushPendingPartnerLogouts(apiBase: string): Promise<boolean> {
  let pending: PendingPartnerLogout[] = [];
  const now = Date.now();
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
  } catch {
    // A transient secure-storage read failure must not erase a pending logout.
    return false;
  }
  if (!raw) return true;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      pending = parsed.filter((item): item is PendingPartnerLogout =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as PendingPartnerLogout).accessToken === 'string' &&
        typeof (item as PendingPartnerLogout).expiresAt === 'number' &&
        (item as PendingPartnerLogout).expiresAt > now,
      );
    }
  } catch {
    // Corrupt queue is discarded rather than retaining an unbounded credential.
    await SecureStore.deleteItemAsync(PENDING_LOGOUT_KEY).catch(() => {});
    return true;
  }
  const remaining: PendingPartnerLogout[] = [];
  for (const item of pending) {
    try {
      const response = await fetch(apiBase.replace(/\\/+$/, '') + '/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + item.accessToken,
        },
        body: JSON.stringify(item.deviceToken ? { deviceToken: item.deviceToken } : {}),
      });
      // A 401 means this old session is already expired/revoked. Retaining
      // it cannot make logout succeed; the next authenticated account's
      // registration transfers the token through the global unique key.
      if (!response.ok && response.status !== 401) remaining.push(item);
    } catch {
      remaining.push(item);
    }
  }
  try {
    if (remaining.length > 0) {
      await SecureStore.setItemAsync(PENDING_LOGOUT_KEY, JSON.stringify(remaining));
    } else {
      await SecureStore.deleteItemAsync(PENDING_LOGOUT_KEY);
    }
  } catch {
    return false;
  }
  return remaining.length === 0;
}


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
    await rememberDevicePushToken(value);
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
    void rememberDevicePushToken(value);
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
