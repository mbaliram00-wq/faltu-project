/**
 * Design tokens — single source of truth for the buyer-app flat, fresh-green
 * design system. Consumer shells (web/mobile) map these to Tailwind/UnoCSS
 * variables. No raw hex values should live in consumer code.
 */

export interface ColorTokens {
  brand: string;
  brandPressed: string;
  brandSubtle: string;
  surface: string;
  surfaceMuted: string;
  surfaceElevated: string;
  text: string;
  textMuted: string;
  textInverse: string;
  border: string;
  borderStrong: string;
  success: string;
  warning: string;
  error: string;
  info: string;
  focus: string;
}

export const COLOR: ColorTokens = {
  brand: '#059669',
  brandPressed: '#047857',
  brandSubtle: '#D1FAE5',
  surface: '#FFFFFF',
  surfaceMuted: '#F9FAFB',
  surfaceElevated: '#FFFFFF',
  text: '#111827',
  textMuted: '#6B7280',
  textInverse: '#FFFFFF',
  border: '#E5E7EB',
  borderStrong: '#D1D5DB',
  success: '#059669',
  warning: '#D97706',
  error: '#DC2626',
  info: '#2563EB',
  focus: '#0EA5E9',
};

export const SPACING = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  xxxl: 64,
} as const;

export const RADIUS = {
  none: 0,
  sm: 4,
  md: 8,
  lg: 12,
  pill: 999,
} as const;

export const TYPE = {
  fontFamily: {
    display: "'Rubik', system-ui, sans-serif",
    body: "'Nunito', system-ui, sans-serif",
  },
  size: {
    xs: 12,
    sm: 14,
    base: 16,
    lg: 18,
    xl: 20,
    xxl: 24,
    display: 32,
  },
  weight: {
    regular: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  },
  lineHeight: {
    tight: 1.25,
    normal: 1.5,
    relaxed: 1.75,
  },
} as const;

export const DURATION = {
  fast: 120,
  base: 200,
  slow: 320,
} as const;

export interface ElevationTokens {
  none: string;
  sm: string;
  md: string;
  lg: string;
}

export const ELEVATION: ElevationTokens = {
  none: 'none',
  sm: '0 1px 2px rgba(0,0,0,0.04)',
  md: '0 2px 8px rgba(0,0,0,0.06)',
  lg: '0 8px 24px rgba(0,0,0,0.08)',
};

export type ColorToken = keyof typeof COLOR;
export type SpacingToken = keyof typeof SPACING;
export type RadiusToken = keyof typeof RADIUS;
export type TypeSize = keyof typeof TYPE.size;
