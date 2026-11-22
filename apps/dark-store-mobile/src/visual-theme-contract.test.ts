import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';

async function readAppSource(path: string): Promise<string> {
  const candidates = [
    join(process.cwd(), path),
    join(process.cwd(), 'apps/dark-store-mobile', path.replace(/^src\//, 'src/')),
  ];
  for (const candidate of candidates) {
    try { return await readFile(candidate, 'utf8'); } catch { /* try the other workspace root */ }
  }
  throw new Error(`Unable to read dark-store source: ${path}`);
}

describe('dark-store mobile visual theme contract', () => {
  it('uses shared light/dark semantic tokens instead of a separate floor palette', async () => {
    const ui = await readAppSource('src/ui.tsx');
    const app = await readAppSource('App.tsx');

    expect(ui).toContain('useFaltuTheme({ dark })');
    expect(ui).not.toContain('FLOOR_LIGHT');
    expect(ui).not.toContain('#F8CB46');
    expect(ui).not.toContain('#0C831F');
    expect(app).toContain('<ThemeProvider dark={dark}>');
    expect(app).not.toContain('<ThemeProvider dark={dark} floor>');
  });

  it('uses contrast-aware semantic foregrounds and elevation for shared primitives', async () => {
    const ui = await readAppSource('src/ui.tsx');
    expect(ui).toContain("variant === 'primary' ? colors.accent");
    expect(ui).toContain("variant === 'primary' ? colors.textOnAccentPrimary");
    expect(ui).toContain('shadowColor: colors.shadow');
  });

  it('makes inventory scanning and count-mode interactions explicit', async () => {
    const app = await readAppSource('App.tsx');
    expect(app).toContain('title="Scan"');
    expect(app).toContain('accessibilityLabel="Scan barcode"');
    expect(app).toContain('item.location ? `Shelf ${item.location}`');
    expect(app).toContain('item.barcode ? `Barcode ${item.barcode}`');
    expect(app).toContain('disabled={countMode ||');
    expect(app).toContain('isDark ? colors.accentDeep : colors.accentPale');
  });

  it('uses contrast-aware foreground tokens on every selected accent chip', async () => {
    const app = await readAppSource('App.tsx');
    expect(app).toContain('colors.textOnAccentPrimary');
    expect(app).not.toContain('colors.textOnAccent}');
  });
});
