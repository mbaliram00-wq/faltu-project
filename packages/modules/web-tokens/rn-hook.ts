/**
 * useFaltuTheme — React Native hook over the shared RN tokens (rn-tokens.ts).
 * Same light/dark split as web: ops apps force dark ({ dark: true }), buyer
 * follows the system scheme via useColorScheme (react-native core).
 */
import { useColorScheme } from 'react-native';
import { dark, light, partnerDark, partnerLight, type FaltuTheme } from './rn-tokens.js';

export type { FaltuTheme, FaltuColors, FaltuSpacing, FaltuRadius, FaltuZIndex } from './rn-tokens.js';
export { light, dark, partnerLight, partnerDark, DISABLED_OPACITY } from './rn-tokens.js';

/**
 * `palette: 'partner'` swaps in the Swiggy partner-app palette (navy
 * surfaces, orange accent). Opt-in: the buyer and dark-store apps keep the
 * default teal.
 */
export function useFaltuTheme(opts?: { dark?: boolean; palette?: 'default' | 'partner' }): FaltuTheme & { isDark: boolean } {
  const scheme = useColorScheme();
  const isDark = opts?.dark ?? scheme === 'dark';
  if (opts?.palette === 'partner') {
    return { ...(isDark ? partnerDark : partnerLight), isDark };
  }
  return { ...(isDark ? dark : light), isDark };
}