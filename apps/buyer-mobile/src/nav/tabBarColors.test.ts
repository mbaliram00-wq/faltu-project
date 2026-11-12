import { describe, expect, it } from 'vitest';
import { dark, light } from '../../../../packages/modules/web-tokens/rn-tokens.js';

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

const tabTextPairs = [
  { label: 'light active tab', foreground: light.colors.accent, background: light.colors.surface },
  { label: 'light inactive tab', foreground: light.colors.textMuted, background: light.colors.surface },
  { label: 'dark active tab', foreground: dark.colors.accent, background: dark.colors.surface },
  { label: 'dark inactive tab', foreground: dark.colors.textMuted, background: dark.colors.surface },
];

describe('buyer-mobile bottom navigation color contrast', () => {
  it.each(tabTextPairs)('$label text meets WCAG AA (4.5:1)', ({ foreground, background }) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });

  it('light cart badge text meets WCAG AA on its danger fill', () => {
    expect(contrastRatio(light.colors.textOnError, light.colors.danger)).toBeGreaterThanOrEqual(4.5);
  });

  it('dark cart badge text meets WCAG AA on its danger fill', () => {
    expect(contrastRatio(dark.colors.textOnError, dark.colors.danger)).toBeGreaterThanOrEqual(4.5);
  });

  it('light cart badge fill is distinguishable from the navigation surface', () => {
    expect(contrastRatio(light.colors.danger, light.colors.surface)).toBeGreaterThanOrEqual(3);
  });

  it('dark cart badge fill is distinguishable from the navigation surface', () => {
    expect(contrastRatio(dark.colors.danger, dark.colors.surface)).toBeGreaterThanOrEqual(3);
  });
});
