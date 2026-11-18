import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('./ui.tsx', import.meta.url), 'utf8');
const auth = readFileSync(new URL('./auth-copy.ts', import.meta.url), 'utf8');

describe('restaurant partner mobile design system', () => {
  it('uses the shared Faltu light/dark palette, not a competitor palette', () => {
    expect(ui).toContain('useFaltuTheme({ dark })');
    expect(ui).not.toContain("palette: 'partner'");
    expect(auth).toContain("cta: '#0f766e'");
    expect(auth).not.toContain('#e8541f');
  });

  it('keeps compact controls at accessible touch size', () => {
    expect(ui).toContain("btnCompact: { minHeight: 44");
  });

  it('uses larger rounded information surfaces and readable KPI type', () => {
    expect(ui).toContain('borderRadius: radius.lg');
    expect(ui).toContain('minHeight: 76');
    expect(ui).toContain('fontSize: 22');
    expect(ui).toContain('minHeight: 44');
  });
});
