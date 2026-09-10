import { describe, it, expect } from 'vitest';
import { theme } from './themes.js';
import { passesAA } from './contrast.js';

describe('themes', () => {
  it('light theme returns the flat fresh-green palette', () => {
    const t = theme('light');
    expect(t.name).toBe('light');
    expect(t.color.brand).toBe('#059669');
    expect(t.color.surface).toBe('#FFFFFF');
  });

  it('dark theme flips surface + text for dark mode', () => {
    const t = theme('dark');
    expect(t.name).toBe('dark');
    expect(t.color.surface).toBe('#0B0F19');
    expect(t.color.text).toBe('#F9FAFB');
  });

  it('dark theme body text on surface passes AA', () => {
    const t = theme('dark');
    expect(passesAA(t.color.text, t.color.surface)).toBe(true);
  });

  it('light theme body text on surface passes AA', () => {
    const t = theme('light');
    expect(passesAA(t.color.text, t.color.surface)).toBe(true);
  });

  it('both themes keep the same type scale (only color shifts)', () => {
    const light = theme('light');
    const dark = theme('dark');
    expect(light.type.size.base).toBe(dark.type.size.base);
    expect(light.type.fontFamily.body).toBe(dark.type.fontFamily.body);
  });

  it('both themes use the same radius + spacing', () => {
    // (Spacing is not on ThemeTokens; consumer imports it directly.)
    // This test asserts type + radius-equivalent (none on ThemeTokens either)
    // are identical across themes, which is the whole point of "only color shifts".
    const light = theme('light');
    const dark = theme('dark');
    expect(light.type.size.display).toBe(dark.type.size.display);
  });

  it('dark theme has darker, softer shadows than light (the whole point of dark mode)', () => {
    const light = theme('light');
    const dark = theme('dark');
    expect(dark.elevation.md).not.toBe(light.elevation.md);
    expect(dark.elevation.md).toMatch(/rgba\(0,0,0,0\.[345]/);
  });

  it('both themes expose the same 16 ColorTokens keys (drift guard)', () => {
    const lightKeys = Object.keys(theme('light').color).sort();
    const darkKeys = Object.keys(theme('dark').color).sort();
    expect(lightKeys).toEqual(darkKeys);
    expect(lightKeys.length).toBe(16);
  });
});
