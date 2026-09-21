/**
 * Best-effort local settings.
 *
 * A rider's phone is unlocked and pocketed all shift; re-pasting a token every
 * time is friction with no security benefit. Every write is best-effort — a
 * storage failure must never break the app.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'faltu_rider:';

export const KEYS = {
  token: `${PREFIX}token`,
  availability: `${PREFIX}availability`,
  vehicle: `${PREFIX}vehicle`,
} as const;

export async function loadSetting(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function saveSetting(key: string, value: string | null): Promise<void> {
  try {
    if (value == null) await AsyncStorage.removeItem(key);
    else await AsyncStorage.setItem(key, value);
  } catch {
    /* best effort */
  }
}
