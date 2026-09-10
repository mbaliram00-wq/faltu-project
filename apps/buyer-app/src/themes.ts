/**
 * Themes — wraps design-tokens into a named bundle. The consumer flips
 * `theme('light' | 'dark')` to switch palettes. Type + spacing + radius +
 * elevation stay constant across themes; only color and shadow shift.
 *
 * No consumer in this package flips themes yet — this module exists so the
 * surface is locked and a future web/mobile shell can opt in.
 */

import { COLOR, TYPE, ELEVATION } from './design-tokens.js';

export type ThemeName = 'light' | 'dark';

export interface ThemeTokens {
  name: ThemeName;
  color: typeof COLOR;
  type: typeof TYPE;
  elevation: typeof ELEVATION;
}

const LIGHT: ThemeTokens = {
  name: 'light',
  color: COLOR,
  type: TYPE,
  elevation: ELEVATION,
};

const DARK: ThemeTokens = {
  name: 'dark',
  color: {
    brand: '#10B981',
    brandPressed: '#34D399',
    brandSubtle: '#064E3B',
    surface: '#0B0F19',
    surfaceMuted: '#111827',
    surfaceElevated: '#1F2937',
    text: '#F9FAFB',
    textMuted: '#9CA3AF',
    textInverse: '#111827',
    border: '#374151',
    borderStrong: '#4B5563',
    success: '#10B981',
    warning: '#FBBF24',
    error: '#F87171',
    info: '#60A5FA',
    focus: '#38BDF8',
  },
  type: TYPE,
  elevation: {
    none: 'none',
    sm: '0 1px 2px rgba(0,0,0,0.3)',
    md: '0 2px 8px rgba(0,0,0,0.4)',
    lg: '0 8px 24px rgba(0,0,0,0.5)',
  },
};

export function theme(name: ThemeName): ThemeTokens {
  return name === 'dark' ? DARK : LIGHT;
}
