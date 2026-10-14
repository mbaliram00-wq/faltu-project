/**
 * Rider app theme — ops surface, forced dark per the rn-tokens light/dark split
 * (light = buyer, dark = ops). Reuses @faltu/web-tokens/rn; no local palette.
 */
import { Platform } from 'react-native';
import { useFaltuTheme, type FaltuColors, type FaltuTheme } from '@faltu/web-tokens/rn';

export type AppTheme = FaltuTheme & { isDark: boolean };

export function useAppTheme(): AppTheme {
  return useFaltuTheme({ dark: true });
}

/** Minimum touch target: 48dp Android / 44pt iOS (WCAG target size). */
export const MIN_TAP = 48;

/**
 * Type scale. Tokens carry no typography, so the rider app pins one here:
 * four sizes, one weight per role. Numbers are big and tabular-ish because
 * money and countdowns are the two things a rider reads at a glance.
 */
export const TYPE = {
  /** Screen hero: the one number or word that matters now. */
  hero: 32,
  /** Card hero (offer value, weekly net). */
  title: 22,
  /** Section heading (uppercase, tracked). */
  section: 12,
  /** Body / labels. */
  body: 14,
  /** Secondary detail. */
  caption: 12,
  /** Tab bar labels. */
  tab: 10,
} as const;

/** Bottom-nav height including the label (excludes safe-area inset). */
export const TAB_BAR_HEIGHT = 60;

/**
 * Liquid-glass surfaces. Apple's model: only the floating chrome (header, tab
 * bar, sheets) refracts — content cards stay translucent with a hairline
 * highlight so text contrast survives on any backdrop.
 */
export const GLASS = {
  /** Blur strength for floating chrome (0–100). */
  chromeIntensity: 40,
  /** Blur strength for decorative only — text-bearing surfaces never blur. */
  surfaceIntensity: 20,
  /**
   * Translucent fill layered over the blur. Dark slate, not a white film:
   * white-on-dark reads milky and grays out the backdrop's colour.
   */
  fill: 'rgba(18, 28, 46, 0.55)',
  fillStrong: 'rgba(24, 36, 58, 0.65)',
  /** Inline cards ride the ambient at high alpha — refractive blur is chrome only. */
  cardFill: 'rgba(20, 32, 52, 0.72)',
  /** Perimeter edge: canonical dark value (tokens.css `--glass-border`). */
  edge: 'rgba(255, 255, 255, 0.24)',
  edgeSoft: 'rgba(255, 255, 255, 0.10)',
  /** Specular top rim — bright catch with a quick falloff, not a flat strip. */
  highlight: ['rgba(255, 255, 255, 0.30)', 'rgba(255, 255, 255, 0.08)', 'rgba(255, 255, 255, 0)'] as const,
  /** Button gloss: softer specular falloff for ActionButton keys. */
  gloss: ['rgba(255, 255, 255, 0.22)', 'rgba(255, 255, 255, 0)'] as const,
  /** Scroll edge: content fades into the backdrop where it meets chrome. */
  scrollFade: 'rgba(11, 18, 32, 0.92)',
  /** Transparent end of the scroll-edge gradient (same base colour, 0 alpha). */
  scrollFadeClear: 'rgba(11, 18, 32, 0)',
  /** Accent-tinted glass for hero surfaces (offers, active delivery). */
  accentFill: 'rgba(45, 212, 191, 0.14)',
  accentEdge: 'rgba(94, 234, 212, 0.35)',
  dangerFill: 'rgba(248, 113, 113, 0.16)',
  dangerEdge: 'rgba(248, 113, 113, 0.40)',
  warningFill: 'rgba(251, 191, 36, 0.16)',
  warningEdge: 'rgba(251, 191, 36, 0.40)',
} as const;

/**
 * Platform policy for the functional layer. Apple's own cross-platform
 * guidance: don't imitate iOS glass on Android — blur there is costly and
 * inconsistent across versions. Android gets the translucent film + rim
 * (same layer read, no GPU bill); iOS and web get real backdrop blur.
 */
export const GLASS_POLICY = {
  blur: Platform.OS === 'ios' || Platform.OS === 'web',
} as const;

/** Motion durations (ms) — one place, so glass moves at one tempo. */
export const MOTION = {
  fast: 150,
  normal: 220,
  /** Tab bar collapse/expand on scroll — Apple's signature chrome behavior. */
  chrome: 260,
} as const;

/**
 * Opaque replacements when the OS asks for reduced transparency (a11y):
 * every glass surface swaps its blur + film for one of these, never a hole.
 */
export const GLASS_OPAQUE: Record<'default' | 'strong' | 'accent' | 'danger' | 'warning', keyof FaltuColors> = {
  default: 'surfaceHigh',
  strong: 'surfaceHighest',
  accent: 'accentDeep',
  danger: 'statusErrorSurface',
  warning: 'statusWarningSurface',
};

/**
 * Floating-chrome shadow. iOS renders the shadow* props, Android the
 * elevation; unused keys are ignored on each platform, so one token works
 * everywhere.
 */
export const GLASS_SHADOW = {
  shadowColor: '#000',
  shadowOpacity: 0.45,
  shadowRadius: 24,
  shadowOffset: { width: 0, height: 10 },
  elevation: 14,
} as const;

/**
 * Ambient backdrop for the glass to refract. Colour fields must be strong
 * enough to survive the blur, or the glass renders as uniform navy mush.
 */
export const AMBIENT = {
  top: '#0b1220',
  mid: '#0e1a2b',
  bottom: '#0b1220',
  glowA: 'rgba(45, 212, 191, 0.30)',
  glowB: 'rgba(56, 189, 248, 0.22)',
  glowC: 'rgba(129, 140, 248, 0.18)',
} as const;

