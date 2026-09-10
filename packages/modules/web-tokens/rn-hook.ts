/**
 * useFaltuTheme — React Native hook over the shared RN tokens (rn-tokens.ts).
 * Same light/dark split as web: ops apps force dark ({ dark: true }), buyer
 * follows the system scheme via useColorScheme (react-native core).
 */
import { useColorScheme } from 'react-native';
import { dark, light, type FaltuTheme } from './rn-tokens.js';

export type { FaltuTheme, FaltuColors, FaltuSpacing, FaltuRadius, FaltuZIndex } from './rn-tokens.js';
export { light, dark, DISABLED_OPACITY } from './rn-tokens.js';

export function useFaltuTheme(opts?: { dark?: boolean }): FaltuTheme & { isDark: boolean } {
  const scheme = useColorScheme();
  const isDark = opts?.dark ?? scheme === 'dark';
  return { ...(isDark ? dark : light), isDark };
}