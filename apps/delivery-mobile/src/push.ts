/**
 * Push registration + tap routing (expo-notifications). Fail-soft by design:
 * a dev build without FCM/APNs credentials must still run — the rider keeps
 * the WS channel + polling, and registration is retried on next sign-in.
 */
import { Platform } from 'react-native';
import type { FaltuApiClient } from '@faltu/api-client';
import { normalizeNotificationPermission } from './notificationPermissions';

export interface PushRegistration {
  registered: boolean;
  /** Why registration was skipped — surfaced in logs, never blocks the app. */
  reason?: string;
}

/**
 * Ask for permission, resolve the native device token (FCM/APNs), and register
 * it with the monolith (`PUT /notifications/devices`). Web is a no-op.
 */
export async function registerForPush(client: FaltuApiClient): Promise<PushRegistration> {
  if (Platform.OS === 'web') return { registered: false, reason: 'web' };
  try {
    const Notifications = await import('expo-notifications');
    const current = normalizeNotificationPermission(await Notifications.getPermissionsAsync());
    let granted = current.granted;
    if (!granted && current.canAskAgain) {
      granted = normalizeNotificationPermission(await Notifications.requestPermissionsAsync()).granted;
    }
    if (!granted) return { registered: false, reason: 'permission' };
    const device = await Notifications.getDevicePushTokenAsync();
    await client.registerDeviceToken(String(device.data), Platform.OS);
    return { registered: true };
  } catch (err) {
    // No google-services.json / APNs entitlement in a local dev build lands here.
    return { registered: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Deep-link router for notification taps: returns the orderId the tap targets,
 * or null. Cold-start responses are handled by the caller on boot.
 */
export async function orderIdFromLastNotification(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    const Notifications = await import('expo-notifications');
    const response = await Notifications.getLastNotificationResponseAsync();
    const data = response?.notification.request.content.data as { orderId?: unknown } | undefined;
    return typeof data?.orderId === 'string' ? data.orderId : null;
  } catch {
    return null;
  }
}

/** Subscribe to notification taps while the app is running. */
export async function subscribeNotificationTaps(
  handler: (orderId: string) => void,
): Promise<{ remove: () => void } | null> {
  if (Platform.OS === 'web') return null;
  try {
    const Notifications = await import('expo-notifications');
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as { orderId?: unknown } | undefined;
      if (typeof data?.orderId === 'string') handler(data.orderId);
    });
    return { remove: () => sub.remove() };
  } catch {
    return null;
  }
}
