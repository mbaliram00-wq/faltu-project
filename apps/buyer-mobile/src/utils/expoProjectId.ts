/**
 * Resolve the EAS project ID for Expo push token registration.
 *
 * Expo SDK 50+ requires a projectId to be passed to
 * `Notifications.getExpoPushTokenAsync()`. The ID comes from the app config
 * (`extra.eas.projectId`) or the EAS config (`easConfig.projectId`).
 *
 * Returns null when the project is not linked — callers must treat that as a
 * configuration error and must NOT substitute a placeholder (e.g. the Firebase
 * project id `faltu-dev`, which is a different thing entirely).
 */
export function resolveEasProjectId(
  expoConfig?: { extra?: { eas?: { projectId?: string } } } | null,
  easConfig?: { projectId?: string } | null,
): string | null {
  const fromConfig = expoConfig?.extra?.eas?.projectId;
  const fromEas = easConfig?.projectId;
  const id = fromConfig ?? fromEas;
  if (typeof id === 'string' && id.trim() !== '') return id.trim();
  return null;
}
