/**
 * React Native design tokens — semantic colour system for the buyer mobile app.
 * Light = buyer surfaces, dark = dark-mode buyer surfaces.
 * All keys are camelCase. Node-safe (no react-native import).
 */

export interface FaltuColors {
  /* ── Background ─────────────────────────────────────────── */
  bg: string;
  bgRaised: string;

  /* ── Surface hierarchy (low → high) ─────────────────────── */
  surface: string;
  surfaceLow: string;
  surfaceHigh: string;
  surfaceHighest: string;
  cardOverlay: string;

  /* ── Content ────────────────────────────────────────────── */
  text: string;
  textStrong: string;
  textSecondary: string;
  textTertiary: string;
  textMuted: string;
  textDisabled: string;

  /* ── Border ─────────────────────────────────────────────── */
  border: string;
  borderStrong: string;
  borderSubtle: string;

  /* ── Brand accent ───────────────────────────────────────── */
  accent: string;
  accentStrong: string;
  accentSoft: string;
  accentDeep: string;
  accentPale: string;

  /* ── Danger (destructive actions) ───────────────────────── */
  danger: string;
  dangerHover: string;

  /* ── Semantic status ────────────────────────────────────── */
  statusSuccess: string;
  statusWarning: string;
  statusError: string;
  statusInfo: string;
  statusSuccessSurface: string;
  statusWarningSurface: string;
  statusErrorSurface: string;
  statusInfoSurface: string;

  /* ── On-status text (accessible contrast on status bgs) ── */
  textOnSuccess: string;
  /** Foreground on a solid success fill (not the pale success surface). */
  textOnSuccessFill: string;
  textOnWarning: string;
  textOnError: string;
  textOnInfo: string;

  /* ── On-accent text ─────────────────────────────────────── */
  textOnAccent: string;
  /**
   * Text on a filled accent surface. White when the accent is dark
   * (Swiggy orange), the deep accent when it is light (mint) — white on
   * mint would be 1.9:1.
   */
  textOnAccentPrimary: string;
  textOnAccentMuted: string;
  /** Muted foreground on a filled brand-accent surface. */
  textOnAccentMutedPrimary: string;
  /** Foreground on an offer badge/ribbon fill. */
  textOnOffer: string;

  /* ── Commerce ───────────────────────────────────────────── */
  offer: string;
  offerSurface: string;
  price: string;
  priceOld: string;
  priceSavings: string;
  stockAvailable: string;
  stockUnavailable: string;

  /* ── Rating ─────────────────────────────────────────────── */
  rating: string;
  ratingSurface: string;

  /* ── Utility ────────────────────────────────────────────── */
  skeletonBase: string;
  skeletonGlow: string;
  focusRing: string;
  scrim: string;
  overlay: string;
  /** Strong scrim for white labels rendered over arbitrary product photography. */
  imageScrim: string;
  shadow: string;
  networkSlow: string;
  networkOffline: string;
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
    /* Background */
    bg: '#f8fafc',
    bgRaised: '#f1f5f9',

    /* Surface hierarchy */
    surface: '#ffffff',
    surfaceLow: '#f1f5f9',
    surfaceHigh: '#f8fafc',
    surfaceHighest: '#ffffff',
    cardOverlay: 'rgba(15, 23, 42, 0.92)',

    /* Content */
    text: '#0f172a',
    textStrong: '#1e293b',
    textSecondary: '#334155',
    textTertiary: '#475569',
    textMuted: '#596579',
    textDisabled: '#94a3b8',

    /* Border */
    border: '#e2e8f0',
    borderStrong: '#7f8a9d',
    borderSubtle: '#f1f5f9',

    /* Brand accent */
    accent: '#0f766e',
    accentStrong: '#14b8a6',
    accentSoft: '#5eead4',
    accentDeep: '#042f2e',
    accentPale: '#ccfbf1',

    /* Danger */
    danger: '#dc2626',
    dangerHover: '#b91c1c',

    /* Status */
    statusSuccess: '#047857',
    statusWarning: '#b45309',
    statusError: '#b91c1c',
    statusInfo: '#2563eb',
    statusSuccessSurface: '#ecfdf5',
    statusWarningSurface: '#fffbeb',
    statusErrorSurface: '#fef2f2',
    statusInfoSurface: '#eff6ff',

    /* On-status text */
    textOnSuccess: '#ffffff',
    textOnSuccessFill: '#ffffff',
    textOnWarning: '#ffffff',
    textOnError: '#ffffff',
    textOnInfo: '#0f172a',

    /* On-accent text */
    textOnAccent: '#ffffff',
    textOnAccentPrimary: '#ffffff',
    textOnAccentMuted: 'rgba(255, 255, 255, 0.90)',
    textOnAccentMutedPrimary: '#e6fffb',
    textOnOffer: '#ffffff',

    /* Commerce */
    offer: '#c2410c',
    offerSurface: '#fff7ed',
    price: '#0f172a',
    priceOld: '#596579',
    priceSavings: '#047857',
    stockAvailable: '#047857',
    stockUnavailable: '#dc2626',

    /* Rating */
    rating: '#a16207',
    ratingSurface: 'rgba(255, 193, 7, 0.1)',

    /* Utility */
    skeletonBase: '#e2e8f0',
    skeletonGlow: '#cbd5e1',
    focusRing: '#0f766e',
    scrim: 'rgba(9, 9, 11, 0.4)',
    overlay: 'rgba(9, 9, 11, 0.5)',
    imageScrim: 'rgba(9, 9, 11, 0.62)',
    shadow: '#0f172a',
    networkSlow: '#b45309',
    networkOffline: '#dc2626',
  },
  space: { '2xs': 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, '2xl': 48, '3xl': 64 },
  radius: { none: 0, xs: 4, sm: 6, md: 10, lg: 14, xl: 20, full: 9999 },
  z: { sticky: 100, header: 200, overlay: 300, sheet: 400, modal: 500, toast: 600, dev: 900 },
};

export const dark: FaltuTheme = {
  colors: {
    /* Background */
    bg: '#0f172a',
    bgRaised: '#1e293b',

    /* Surface hierarchy */
    surface: '#1e293b',
    surfaceLow: '#162032',
    surfaceHigh: '#253347',
    surfaceHighest: '#2d3d52',
    cardOverlay: 'rgba(15, 23, 42, 0.92)',

    /* Content — distinct hierarchy (not all #cbd5e1) */
    text: '#e2e8f0',
    textStrong: '#f1f5f9',
    textSecondary: '#cbd5e1',
    textTertiary: '#94a3b8',
    textMuted: '#94a3b8',
    textDisabled: '#475569',

    /* Border */
    border: '#334155',
    borderStrong: '#718096',
    borderSubtle: '#1e293b',

    /* Brand accent */
    accent: '#2dd4bf',
    accentStrong: '#5eead4',
    accentSoft: '#042f2e',
    accentDeep: '#042f2e',
    accentPale: '#ccfbf1',

    /* Danger */
    danger: '#f87171',
    dangerHover: '#fca5a5',

    /* Status */
    statusSuccess: '#34d399',
    statusWarning: '#fbbf24',
    statusError: '#f87171',
    statusInfo: '#60a5fa',
    statusSuccessSurface: '#022c22',
    statusWarningSurface: '#451a03',
    statusErrorSurface: '#450a0a',
    statusInfoSurface: '#172554',

    /* On-status text */
    textOnSuccess: '#ffffff',
    textOnSuccessFill: '#022c22',
    textOnWarning: '#1a1a1a',
    textOnError: '#450a0a', /* dark danger is light red — dark text = 5.9:1 (white was 2.8:1) */
    textOnInfo: '#e2e8f0',

    /* On-accent text — stays white for parity with tokens.css dark
       (buyer-web pairs it over dark overlays). Ops apps pick accentDeep at
       the Btn call site when isDark (mint accent + white = 1.9:1). */
    textOnAccent: '#ffffff',
    textOnAccentPrimary: '#042f2e',
    textOnAccentMuted: 'rgba(255, 255, 255, 0.90)',
    textOnAccentMutedPrimary: '#134e4a',
    textOnOffer: '#431407',

    /* Commerce */
    offer: '#fb923c',
    offerSurface: '#431407',
    price: '#f1f5f9',
    priceOld: '#94a3b8',
    priceSavings: '#34d399',
    stockAvailable: '#34d399',
    stockUnavailable: '#f87171',

    /* Rating */
    rating: '#fbbf24',
    ratingSurface: 'rgba(251, 191, 36, 0.15)',

    /* Utility */
    skeletonBase: '#1e293b',
    skeletonGlow: '#334155',
    focusRing: '#2dd4bf',
    scrim: 'rgba(0, 0, 0, 0.6)',
    overlay: 'rgba(0, 0, 0, 0.5)',
    imageScrim: 'rgba(0, 0, 0, 0.62)',
    shadow: '#000000',
    networkSlow: '#fbbf24',
    networkOffline: '#f87171',
  },
  space: { '2xs': 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, '2xl': 48, '3xl': 64 },
  radius: { none: 0, xs: 4, sm: 6, md: 10, lg: 14, xl: 20, full: 9999 },
  z: { sticky: 100, header: 200, overlay: 300, sheet: 400, modal: 500, toast: 600, dev: 900 },
};

/** Shared opacity for disabled interactive elements (§31). */
export const DISABLED_OPACITY = 0.5;

/**
 * Partner palette — Swiggy partner app parity (restaurant console only).
 *
 * Swiggy's partner app runs on a navy business surface with an orange accent
 * (#E8541F), green "online" and amber "pending" states. The buyer/dark-store
 * apps keep the default teal — this palette is opt-in via
 * `useFaltuTheme({ palette: 'partner' })`.
 */
export const partnerDark: FaltuTheme = {
  ...dark,
  colors: {
    ...dark.colors,
    /* Background — Swiggy business navy */
    bg: '#1b2130',
    bgRaised: '#232a3b',

    /* Surface hierarchy */
    surface: '#232a3b',
    surfaceLow: '#1e2534',
    surfaceHigh: '#2b3345',
    surfaceHighest: '#333c50',
    cardOverlay: 'rgba(27, 33, 48, 0.94)',

    /* Content */
    text: '#f2f4f8',
    textStrong: '#ffffff',
    textSecondary: '#c8ceda',
    textTertiary: '#a3abbb',
    textMuted: '#98a1b3',
    textDisabled: '#5d6577',

    /* Border */
    border: '#333c50',
    borderStrong: '#414c63',
    borderSubtle: '#232a3b',

    /* Brand accent — Swiggy orange */
    accent: '#e8541f',
    accentStrong: '#f26a3d',
    accentSoft: '#3a1c10',
    accentDeep: '#b23d12',
    accentPale: '#3a1c10',

    /* Status — online green, pending amber */
    statusSuccess: '#22c55e',
    statusWarning: '#e8a317',
    statusError: '#ef4444',
    statusInfo: '#60a5fa',
    statusSuccessSurface: '#0f2e1c',
    statusWarningSurface: '#3a2a0c',
    statusErrorSurface: '#3a1616',
    statusInfoSurface: '#172554',

    /* On-accent text — white on Swiggy orange is 4.6:1 */
    textOnAccent: '#ffffff',
    textOnAccentPrimary: '#ffffff',
    textOnAccentMuted: 'rgba(255, 255, 255, 0.82)',
    textOnWarning: '#1a1a1a',

    /* Utility */
    focusRing: '#e8541f',
    skeletonBase: '#2b3345',
    skeletonGlow: '#414c63',
  },
};

/** Partner palette, light variant (Swiggy's light surfaces: white cards, orange accent). */
export const partnerLight: FaltuTheme = {
  ...light,
  colors: {
    ...light.colors,
    accent: '#e8541f',
    accentStrong: '#c8461a',
    accentSoft: '#fbe3da',
    accentDeep: '#8f2f0e',
    accentPale: '#fdf1ec',
    textOnAccentPrimary: '#ffffff',
    focusRing: '#e8541f',
    statusWarning: '#b45309',
  },
};
