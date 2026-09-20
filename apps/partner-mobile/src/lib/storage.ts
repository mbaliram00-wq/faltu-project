/**
 * Best-effort local settings.
 *
 * A store device is reopened constantly; re-pasting a token every reload is
 * friction with no security benefit on a managed terminal. Every write is
 * best-effort — a storage failure must never break the console.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'faltu_partner:';

export const KEYS = {
  token: `${PREFIX}token`,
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
