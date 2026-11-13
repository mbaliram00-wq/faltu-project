import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dark, light } from '../../../../packages/modules/web-tokens/rn-tokens.js';
import { mediaTint } from '../utils/mediaTint';

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
}

function linearize(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  return (
    0.2126 * linearize(channel(hex, 0)) +
    0.7152 * linearize(channel(hex, 1)) +
    0.0722 * linearize(channel(hex, 2))
  );
}

function contrastRatio(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const textOnFillPairs: Array<[string, string, string]> = [
  ['light primary CTA', light.colors.textOnAccentPrimary, light.colors.accent],
  ['dark primary CTA', dark.colors.textOnAccentPrimary, dark.colors.accent],
  ['light muted cart copy', light.colors.textOnAccentMutedPrimary, light.colors.accent],
  ['dark muted cart copy', dark.colors.textOnAccentMutedPrimary, dark.colors.accent],
  ['light offer badge', light.colors.textOnOffer, light.colors.offer],
  ['dark offer badge', dark.colors.textOnOffer, dark.colors.offer],
  ['light high-rating badge', light.colors.textOnSuccessFill, light.colors.statusSuccess],
  ['dark high-rating badge', dark.colors.textOnSuccessFill, dark.colors.statusSuccess],
];

const mutedTextPairs: Array<[string, string, string]> = [
  ['light muted text on page', light.colors.textMuted, light.colors.bg],
  ['light muted text on raised surface', light.colors.textMuted, light.colors.bgRaised],
  ['light muted text on card', light.colors.textMuted, light.colors.surface],
  ['dark muted text on page', dark.colors.textMuted, dark.colors.bg],
  ['dark muted text on card', dark.colors.textMuted, dark.colors.surface],
  ['dark muted text on elevated surface', dark.colors.textMuted, dark.colors.surfaceHigh],
];

const statusSurfacePairs: Array<[string, string, string]> = [
  ['light success status', light.colors.statusSuccess, light.colors.statusSuccessSurface],
  ['light warning status', light.colors.statusWarning, light.colors.statusWarningSurface],
  ['light error status', light.colors.statusError, light.colors.statusErrorSurface],
  ['light info status', light.colors.statusInfo, light.colors.statusInfoSurface],
  ['dark success status', dark.colors.statusSuccess, dark.colors.statusSuccessSurface],
  ['dark warning status', dark.colors.statusWarning, dark.colors.statusWarningSurface],
  ['dark error status', dark.colors.statusError, dark.colors.statusErrorSurface],
  ['dark info status', dark.colors.statusInfo, dark.colors.statusInfoSurface],
];

const controlBorderPairs: Array<[string, string, string]> = [
  ['light strong border on page', light.colors.borderStrong, light.colors.bgRaised],
  ['light strong border on card', light.colors.borderStrong, light.colors.surface],
  ['dark strong border on card', dark.colors.borderStrong, dark.colors.surface],
  ['dark strong border on raised card', dark.colors.borderStrong, dark.colors.surfaceHigh],
];

describe('buyer-mobile semantic colour contrast', () => {
  it.each(textOnFillPairs)('%s meets WCAG AA', (_label, foreground, background) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(mutedTextPairs)('%s meets WCAG AA', (_label, foreground, background) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(controlBorderPairs)('%s is distinguishable as a control boundary', (_label, foreground, background) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(3);
  });

  it('rating stars meet the non-text contrast target in both themes', () => {
    expect(contrastRatio(light.colors.rating, light.colors.surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(dark.colors.rating, dark.colors.surface)).toBeGreaterThanOrEqual(3);
  });

  it('Food and Grocery service tints have readable foregrounds in both themes', () => {
    const servicePairs: Array<[string, string]> = [
      ['#FFFFFF', '#C2410C'],
      ['#FFFFFF', '#166534'],
      ['#111827', '#FDBA74'],
      ['#111827', '#4ADE80'],
      ['#FDBA74', dark.colors.surfaceHigh],
      ['#4ADE80', dark.colors.surfaceHigh],
    ];
    for (const [foreground, background] of servicePairs) {
      expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('ServiceSwitcher consumes the mode-specific service foreground and tint tokens', () => {
    const source = readFileSync(new URL('../components/ServiceSwitcher.tsx', import.meta.url), 'utf8');
    expect(source).toContain('isDark ? opt.tintDark : opt.tint');
    expect(source).toContain('isDark ? opt.onTintDark : opt.onTint');
  });

  it('primary controls use the primary on-accent foreground token', () => {
    const appButton = readFileSync(new URL('../components/AppButton.tsx', import.meta.url), 'utf8');
    const stickyCart = readFileSync(new URL('../components/StickyCartBar.tsx', import.meta.url), 'utf8');
    expect(appButton).toContain('colors.textOnAccentPrimary');
    expect(stickyCart).toContain('colors.textOnAccentPrimary');
    expect(stickyCart).toContain('colors.textOnAccentMutedPrimary');
  });

  it('offer and success badges use their dedicated foreground tokens', () => {
    const productTile = readFileSync(new URL('../components/ProductTile.tsx', import.meta.url), 'utf8');
    const productCard = readFileSync(new URL('../components/ProductCard.tsx', import.meta.url), 'utf8');
    const restaurantCard = readFileSync(new URL('../components/RestaurantCard.tsx', import.meta.url), 'utf8');
    expect(productTile).toContain('colors.textOnOffer');
    expect(productCard).toContain('colors.textOnOffer');
    expect(restaurantCard).toContain('colors.textOnOffer');
    expect(restaurantCard).toContain('colors.textOnSuccessFill');
  });

  it.each(statusSurfacePairs)('%s text remains readable on its semantic surface', (_label, foreground, background) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });

  it('generated fallback media tiles keep readable monogram text in both themes', () => {
    // Single-character seeds 0–5 cover every entry in mediaTint's six-colour palettes.
    for (let index = 0; index < 6; index += 1) {
      const seed = String(index);
      expect(contrastRatio(light.colors.textMuted, mediaTint(seed, false))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(dark.colors.textMuted, mediaTint(seed, true))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('sticky cart uses the existing muted-on-accent token spelling', () => {
    const stickyCart = readFileSync(new URL('../components/StickyCartBar.tsx', import.meta.url), 'utf8');
    expect(stickyCart).toContain('colors.textOnAccentMutedPrimary');
    expect(stickyCart).not.toContain('textOnAccentPrimaryMutedPrimary');
  });

  it('destructive order cancellation uses the destructive foreground token', () => {
    const orderDetail = readFileSync(new URL('../screens/OrderDetailScreen.tsx', import.meta.url), 'utf8');
    expect(orderDetail).toContain('color: colors.textOnError }]}>Cancel Order</Text>');
  });
});
