export type OsNotificationPermission = 'granted' | 'denied' | 'undetermined';

export interface NotificationPermissionSnapshot {
  status: OsNotificationPermission;
  granted: boolean;
  canAskAgain: boolean;
}

/**
 * Normalize expo-notifications permission payloads without trusting version-
 * specific declaration fields. SDK 58's status payload typings omit fields
 * that are present in the native response at runtime.
 */
export function normalizeNotificationPermission(response: unknown): NotificationPermissionSnapshot {
  if (typeof response !== 'object' || response === null) {
    return { status: 'undetermined', granted: false, canAskAgain: false };
  }

  const value = response as Record<string, unknown>;
  const granted = value['granted'] === true || value['status'] === 'granted';
  const rawStatus = value['status'];
  const status: OsNotificationPermission =
    rawStatus === 'granted' || rawStatus === 'denied' || rawStatus === 'undetermined'
      ? rawStatus
      : granted
        ? 'granted'
        : 'undetermined';

  return {
    status,
    granted,
    canAskAgain: value['canAskAgain'] === true,
  };
}
