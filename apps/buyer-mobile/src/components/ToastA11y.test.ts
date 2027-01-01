// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./ToastContainer.tsx', import.meta.url), 'utf8');

describe('ToastContainer toastA11y contract', () => {
  it('exports toastA11y with urgent alert semantics for error/warning', () => {
    expect(source).toContain("export function toastA11y(kind: ToastKind)");
    expect(source).toContain("const urgent = kind === 'error' || kind === 'warning';");
    expect(source).toContain("accessibilityRole: urgent ? ('alert' as const) : ('text' as const)");
    expect(source).toContain("accessibilityLiveRegion: urgent ? ('assertive' as const) : ('polite' as const)");
  });
});
