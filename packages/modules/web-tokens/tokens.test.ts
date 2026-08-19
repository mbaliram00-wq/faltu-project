import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tokensCss = join(repo, 'packages/modules/web-tokens/tokens.css');
const componentsCss = join(repo, 'packages/modules/web-tokens/components.css');
const webApps = ['admin-web', 'buyer-web', 'kitchen-web', 'manager-web', 'partner-web', 'picker-web', 'rider-web', 'supplier-web', 'support-web'];

const VARS = [
  '--color-bg',
  '--color-bg-raised',
  '--color-surface',
  '--color-text',
  '--color-text-strong',
  '--color-text-secondary',
  '--color-text-tertiary',
  '--color-text-muted',
  '--color-border',
  '--color-border-strong',
  '--color-accent',
  '--color-accent-strong',
  '--color-accent-soft',
  '--color-accent-deep',
  '--color-accent-pale',
  '--color-danger',
  '--color-danger-hover',
  '--color-focus-ring',
  '--color-scrim',
  '--color-status-success',
  '--color-status-warning',
  '--color-status-error',
  '--color-status-info',
  '--color-status-success-surface',
  '--color-status-warning-surface',
  '--color-status-error-surface',
  '--color-status-info-surface',
  '--color-skeleton-base',
  '--color-skeleton-glow',
  '--z-sticky',
  '--z-header',
  '--z-overlay',
  '--z-sheet',
  '--z-modal',
  '--z-toast',
  '--z-dev',
];

const lum = (hex: string): number => {
  const c = hex.replace('#', '');
  const v = (i: number) => parseInt(c.slice(i, i + 2), 16) / 255;
  const f = (x: number) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(v(0)) + 0.7152 * f(v(2)) + 0.0722 * f(v(4));
};

const contrast = (a: string, b: string): number => {
  const [la, lb] = [lum(a), lum(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

const cssOf = (): string => readFileSync(tokensCss, 'utf8');

/** Every palette hex that must never be hardcoded in an app's style.css. */
const BANNED_HEX = [
  '#0f172a', '#1e293b', '#334155', '#475569', '#64748b', '#94a3b8',
  '#e2e8f0', '#cbd5e1', '#f8fafc', '#f1f5f9', '#fff', '#ffffff',
  '#0f766e', '#14b8a6', '#5eead4', '#042f2e', '#ccfbf1', '#f43f5e',
];

describe('web design tokens (@faltu/modules/web-tokens)', () => {
  it('tokens.css defines every semantic variable', () => {
    const css = readFileSync(tokensCss, 'utf8');
    for (const v of VARS) {
      expect(css).toContain(`${v}:`);
    }
  });

  it('muted text meets WCAG AA (#64748b, not #94a3b8)', () => {
    const css = readFileSync(tokensCss, 'utf8');
    expect(css).toMatch(/--color-text-muted:\s*#64748b/);
    expect(css).not.toMatch(/--color-text-muted:\s*#94a3b8/);
  });

  it('tokens.css ships a global :focus-visible rule', () => {
    const css = cssOf();
    expect(css).toMatch(/:focus-visible\s*\{/);
  });

  it('focus ring: light = primary/700, dark = primary/400 (WCAG 2.4.7)', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-focus-ring:\s*#0f766e/);
    expect(css).toMatch(/--color-focus-ring:\s*#2dd4bf/);
  });

  it('focus-visible rule consumes var(--color-focus-ring)', () => {
    expect(cssOf()).toMatch(/:focus-visible\s*\{[^}]*var\(--color-focus-ring\)/);
  });

  it('scrim: light = neutral/950 @ 40%, dark = black @ 60%', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-scrim:\s*rgba\(9, 9, 11, 0\.4\)/);
    expect(css).toMatch(/--color-scrim:\s*rgba\(0, 0, 0, 0\.6\)/);
  });

  it('z-index scale fixed per UI_UX_SYSTEM.md §5a', () => {
    const css = cssOf();
    expect(css).toMatch(/--z-sticky:\s*100/);
    expect(css).toMatch(/--z-header:\s*200/);
    expect(css).toMatch(/--z-overlay:\s*300/);
    expect(css).toMatch(/--z-sheet:\s*400/);
    expect(css).toMatch(/--z-modal:\s*500/);
    expect(css).toMatch(/--z-toast:\s*600/);
    expect(css).toMatch(/--z-dev:\s*900/);
  });

  it('destructive meets AA: light error/600, hover error/700', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-danger:\s*#dc2626/);
    expect(css).toMatch(/--color-danger-hover:\s*#b91c1c/);
    expect(contrast('#dc2626', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#b91c1c', '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('dark destructive: error/400 + hover error/300 (on-accent is neutral/950)', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-danger:\s*#f87171/);
    expect(css).toMatch(/--color-danger-hover:\s*#fca5a5/);
    expect(contrast('#f87171', '#0f172a')).toBeGreaterThanOrEqual(4.5);
  });

  it('status tokens: light 600/700 text-safe shades, never 500', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-status-success:\s*#047857/);
    expect(css).toMatch(/--color-status-warning:\s*#b45309/);
    expect(css).toMatch(/--color-status-error:\s*#dc2626/);
    expect(css).toMatch(/--color-status-info:\s*#475569/);
    const pairs: Array<[string, string]> = [
      ['#047857', '#f8fafc'],
      ['#b45309', '#f8fafc'],
      ['#dc2626', '#f8fafc'],
      ['#475569', '#f8fafc'],
    ];
    for (const [fg, bg] of pairs) {
      expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(css).not.toMatch(/--color-status-(success|warning|error):\s*#(10b981|f59e0b|ef4444)/);
  });

  it('status tokens: dark 400 shades, 4.5:1 on dark page', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-status-success:\s*#34d399/);
    expect(css).toMatch(/--color-status-warning:\s*#fbbf24/);
    expect(css).toMatch(/--color-status-error:\s*#f87171/);
    expect(css).toMatch(/--color-status-info:\s*#94a3b8/);
    for (const fg of ['#34d399', '#fbbf24', '#f87171', '#94a3b8']) {
      expect(contrast(fg, '#0f172a')).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('status surfaces ship per mode (50 shades light, 950 dark)', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-status-success-surface:\s*#ecfdf5/);
    expect(css).toMatch(/--color-status-warning-surface:\s*#fffbeb/);
    expect(css).toMatch(/--color-status-error-surface:\s*#fef2f2/);
    expect(css).toMatch(/--color-status-info-surface:\s*#f1f5f9/);
    expect(css).toMatch(/--color-status-success-surface:\s*#022c22/);
    expect(css).toMatch(/--color-status-warning-surface:\s*#451a03/);
    expect(css).toMatch(/--color-status-error-surface:\s*#450a0a/);
    expect(css).toMatch(/--color-status-info-surface:\s*#1e293b/);
  });

  it('skeleton tokens ship (shimmer fill + glow, both modes)', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-skeleton-base:\s*#e2e8f0/);
    expect(css).toMatch(/--color-skeleton-glow:\s*#cbd5e1/);
    expect(css).toMatch(/--color-skeleton-base:\s*#1e293b/);
    expect(css).toMatch(/--color-skeleton-glow:\s*#334155/);
  });

  for (const app of ['admin-web', 'kitchen-web', 'manager-web', 'partner-web']) {
    it(`${app}: danger button consumes var(--color-danger-hover) on hover`, () => {
      const css = readFileSync(join(repo, `apps/${app}/src/style.css`), 'utf8');
      expect(css).toContain('var(--color-danger)');
      expect(css).toMatch(/button\.danger:hover[^{]*\{[^}]*var\(--color-danger-hover\)/);
    });
  }

  for (const app of webApps) {
    it(`${app}: imports tokens.css and hardcodes no palette hexes`, () => {
      const main = readFileSync(join(repo, `apps/${app}/src/main.ts`), 'utf8');
      expect(main).toContain('packages/modules/web-tokens/tokens.css');

      const css = readFileSync(join(repo, `apps/${app}/src/style.css`), 'utf8');
      const lower = css.toLowerCase();
      for (const hex of BANNED_HEX) {
        expect(lower).not.toContain(hex);
      }
      expect(lower).not.toContain('rgba(15, 23, 42');
    });
  }

  it('tokens.css exists', () => {
    expect(existsSync(tokensCss)).toBe(true);
  });

  it('spacing scale ships (UI_UX_SYSTEM.md §2 — 4px base grid)', () => {
    const css = cssOf();
    expect(css).toMatch(/--space-2xs:\s*4px/);
    expect(css).toMatch(/--space-xs:\s*8px/);
    expect(css).toMatch(/--space-sm:\s*12px/);
    expect(css).toMatch(/--space-md:\s*16px/);
    expect(css).toMatch(/--space-lg:\s*24px/);
    expect(css).toMatch(/--space-xl:\s*32px/);
    expect(css).toMatch(/--space-2xl:\s*48px/);
    expect(css).toMatch(/--space-3xl:\s*64px/);
  });

  it('radius scale ships (UI_UX_SYSTEM.md §5)', () => {
    const css = cssOf();
    expect(css).toMatch(/--radius-none:\s*0/);
    expect(css).toMatch(/--radius-xs:\s*4px/);
    expect(css).toMatch(/--radius-sm:\s*6px/);
    expect(css).toMatch(/--radius-md:\s*10px/);
    expect(css).toMatch(/--radius-lg:\s*14px/);
    expect(css).toMatch(/--radius-xl:\s*20px/);
    expect(css).toMatch(/--radius-full:\s*9999px/);
  });

  it('components.css exists and declares every shared class', () => {
    const css = readFileSync(componentsCss, 'utf8');
    for (const sel of ['.wrap', '.row', '.muted', '.card', 'label', 'input', 'select', 'textarea', 'button', 'button.ghost', 'button.danger', 'button:disabled', 'table', 'th', 'td', '.status', '.badge']) {
      const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(css).toMatch(new RegExp(`(?:^|,|\\n)\\s*${esc}\\s*(?:,|\\{)`));
    }
  });

  it('components.css hardcodes no palette hexes', () => {
    const css = readFileSync(componentsCss, 'utf8');
    for (const hex of BANNED_HEX) {
      expect(css.toLowerCase()).not.toContain(hex);
    }
  });

  it('components.css ships html.dark overrides for ops apps', () => {
    const css = readFileSync(componentsCss, 'utf8');
    expect(css).toMatch(/html\.dark\s+body/);
    expect(css).toMatch(/html\.dark\s+\.wrap/);
    expect(css).toMatch(/html\.dark\s+\.card/);
    expect(css).toMatch(/html\.dark\s+\.badge/);
  });

  it('components.css: dark danger keeps danger bg (html.dark button must not shadow it)', () => {
    const css = readFileSync(componentsCss, 'utf8');
    expect(css).toMatch(/html\.dark\s+button\.danger\s*\{[^}]*var\(--color-danger\)/);
    expect(css).toMatch(/html\.dark\s+button\.danger:hover\s*\{[^}]*var\(--color-danger-hover\)/);
    expect(css.indexOf('button.danger')).toBeLessThan(css.indexOf('html.dark button.danger'));
  });

  it('components.css: dark badge bg+text are distinct tokens (no 1:1 contrast)', () => {
    const css = readFileSync(componentsCss, 'utf8');
    const block = css.slice(css.indexOf('html.dark .badge'));
    expect(block).toMatch(/background:\s*var\(--color-border\)/);
    expect(block).toMatch(/color:\s*var\(--color-text\)/);
  });
});
