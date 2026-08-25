/**
 * React Native design tokens — exact parity with tokens.css (single source of
 * truth is the CSS file; rn-tokens.test.ts enforces the values match).
 * Light = buyer surfaces, dark = ops apps (same split as web components.css
 * html.dark block). All keys are camelCase of the CSS --color-* tokens.
 * Node-safe (no react-native import) — the hook lives in rn-hook.ts.
 */

export interface FaltuColors {
  bg: string;
  bgRaised: string;
  surface: string;
  cardOverlay: string;
  text: string;
  textStrong: string;
  textSecondary: string;
  textTertiary: string;
  textMuted: string;
  border: string;
  borderStrong: string;
  accent: string;
  accentStrong: string;
  accentSoft: string;
  accentDeep: string;
  accentPale: string;
  danger: string;
  dangerHover: string;
  statusSuccess: string;
  statusWarning: string;
  statusError: string;
  statusInfo: string;
  statusSuccessSurface: string;
  statusWarningSurface: string;
  statusErrorSurface: string;
  statusInfoSurface: string;
  skeletonBase: string;
  skeletonGlow: string;
  focusRing: string;
  scrim: string;
  rating: string;
  ratingSurface: string;
}

export interface FaltuSpacing {
  '2xs': number;
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  '2xl': number;
  '3xl': number;
}

export interface FaltuRadius {
  none: number;
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  full: number;
}

export interface FaltuZIndex {
  sticky: number;
  header: number;
  overlay: number;
  sheet: number;
  modal: number;
  toast: number;
  dev: number;
}

export interface FaltuTheme {
  colors: FaltuColors;
  space: FaltuSpacing;
  radius: FaltuRadius;
  z: FaltuZIndex;
}

export const light: FaltuTheme = {
  colors: {
    bg: '#f8fafc',
    bgRaised: '#f1f5f9',
    surface: '#ffffff',
    cardOverlay: 'rgba(15, 23, 42, 0.92)',
    text: '#0f172a',
    textStrong: '#1e293b',
    textSecondary: '#334155',
    textTertiary: '#475569',
    textMuted: '#64748b',
    border: '#e2e8f0',
    borderStrong: '#cbd5e1',
    accent: '#0f766e',
    accentStrong: '#14b8a6',
    accentSoft: '#5eead4',
    accentDeep: '#042f2e',
    accentPale: '#ccfbf1',
    danger: '#dc2626',
    dangerHover: '#b91c1c',
    statusSuccess: '#047857',
    statusWarning: '#b45309',
    statusError: '#dc2626',
    statusInfo: '#475569',
    statusSuccessSurface: '#ecfdf5',
    statusWarningSurface: '#fffbeb',
    statusErrorSurface: '#fef2f2',
    statusInfoSurface: '#f1f5f9',
    skeletonBase: '#e2e8f0',
    skeletonGlow: '#cbd5e1',
    focusRing: '#0f766e',
    scrim: 'rgba(9, 9, 11, 0.4)',
    rating: '#f59e0b',
    ratingSurface: 'rgba(255, 193, 7, 0.1)',
  },
  space: { '2xs': 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, '2xl': 48, '3xl': 64 },
  radius: { none: 0, xs: 4, sm: 6, md: 10, lg: 14, xl: 20, full: 9999 },
  z: { sticky: 100, header: 200, overlay: 300, sheet: 400, modal: 500, toast: 600, dev: 900 },
};

export const dark: FaltuTheme = {
  colors: {
    bg: '#0f172a',
    bgRaised: '#1e293b',
    surface: '#1e293b',
    cardOverlay: 'rgba(15, 23, 42, 0.92)',
    text: '#e2e8f0',
    textStrong: '#f1f5f9',
    textSecondary: '#cbd5e1',
    textTertiary: '#cbd5e1',
    textMuted: '#cbd5e1',
    border: '#334155',
    borderStrong: '#475569',
    accent: '#2dd4bf',
    accentStrong: '#14b8a6',
    accentSoft: '#5eead4',
    accentDeep: '#042f2e',
    accentPale: '#ccfbf1',
    danger: '#f87171',
    dangerHover: '#fca5a5',
    statusSuccess: '#34d399',
    statusWarning: '#fbbf24',
    statusError: '#f87171',
    statusInfo: '#94a3b8',
    statusSuccessSurface: '#022c22',
    statusWarningSurface: '#451a03',
    statusErrorSurface: '#450a0a',
    statusInfoSurface: '#1e293b',
    skeletonBase: '#1e293b',
    skeletonGlow: '#334155',
    focusRing: '#2dd4bf',
    scrim: 'rgba(0, 0, 0, 0.6)',
    rating: '#fbbf24',
    ratingSurface: 'rgba(251, 191, 36, 0.15)',
  },
  space: { '2xs': 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, '2xl': 48, '3xl': 64 },
  radius: { none: 0, xs: 4, sm: 6, md: 10, lg: 14, xl: 20, full: 9999 },
  z: { sticky: 100, header: 200, overlay: 300, sheet: 400, modal: 500, toast: 600, dev: 900 },
};
