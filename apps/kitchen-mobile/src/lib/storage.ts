/**
 * Best-effort local settings for the KDS.
 *
 * A shared kitchen tablet is reopened constantly — re-pasting a JWT and
 * re-picking the language every shift is pure friction. Every write is
 * best-effort: a storage failure must never break the board.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'faltu_kitchen:';

export const KEYS = {
  token: `${PREFIX}token`,
  lang: `${PREFIX}lang`,
  sound: `${PREFIX}sound`,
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
    /* best effort — never block the board on storage */
  }
}
