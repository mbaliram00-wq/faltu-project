/**
 * Rider app theme — ops surface, forced dark per the rn-tokens light/dark split
 * (light = buyer, dark = ops). Reuses @faltu/web-tokens/rn; no local palette.
 */
import { useFaltuTheme, type FaltuTheme } from '@faltu/web-tokens/rn';

export type AppTheme = FaltuTheme & { isDark: boolean };

export function useAppTheme(): AppTheme {
  return useFaltuTheme({ dark: true });
}

/** Minimum touch target: 48dp Android / 44pt iOS (WCAG target size). */
export const MIN_TAP = 48;
