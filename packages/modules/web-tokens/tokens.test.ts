import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { light, dark } from './rn-tokens.js';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tokensCss = join(repo, 'packages/modules/web-tokens/tokens.css');
const componentsCss = join(repo, 'packages/modules/web-tokens/components.css');
const webApps = ['admin-web', 'buyer-web', 'manager-web', 'dark-store-web', 'picker-web', 'rider-web', 'supplier-web', 'support-web'];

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
  '--color-rating',
  '--color-rating-surface',
  '--color-offer',
  '--color-offer-surface',
  '--color-text-on-offer',
  '--color-text-on-accent-primary',
  '--color-text-on-accent-muted-primary',
  '--color-text-on-success-fill',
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
  '--color-overlay',
  '--color-image-scrim',
  '--color-text-on-accent',
  '--color-text-on-accent-muted',
  '--color-shadow',
  '--color-network-slow',
  '--color-network-offline',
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

/** Extract a CSS block by its opening selector (up to the closing } at nesting depth 0). */
const extractBlock = (css: string, selector: string, offset = 0): string => {
  const start = css.indexOf(selector, offset);
  if (start === -1) return '';
  let depth = 0;
  let i = css.indexOf('{', start);
  for (; i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}') { depth--; if (depth === 0) break; }
  }
  return css.slice(start, i + 1);
};

/** Find the :root block containing glass tokens (the one with --glass-bg). */
const glassRoot = (css: string): string => {
  const glassPos = css.indexOf('--glass-bg:');
  return extractBlock(css, ':root {', Math.max(0, glassPos - 200));
};

/** Find the html.dark block containing glass tokens (the one with --glass-saturate). */
const glassDark = (css: string): string => {
  const glassPos = css.indexOf('--glass-saturate:');
  return extractBlock(css, 'html.dark {', Math.max(0, glassPos - 200));
};

/** Every palette hex that must never be hardcoded in an app's style.css. */
const BANNED_HEX = [
  '#0f172a', '#1e293b', '#334155', '#475569', '#64748b', '#94a3b8',
  '#e2e8f0', '#cbd5e1', '#f8fafc', '#f1f5f9', '#fff', '#ffffff',
  '#0f766e', '#14b8a6', '#5eead4', '#042f2e', '#ccfbf1', '#f43f5e',
];

describe('web design tokens (@faltu/web-tokens)', () => {
  it('tokens.css defines every semantic variable', () => {
    const css = readFileSync(tokensCss, 'utf8');
    for (const v of VARS) {
      expect(css).toContain(`${v}:`);
    }
  });

  it('muted text meets WCAG AA (#596579) on the light raised surface', () => {
    const css = readFileSync(tokensCss, 'utf8');
    const lightBlock = css.slice(0, css.indexOf('html.dark'));
    expect(lightBlock).toMatch(/--color-text-muted:\s*#596579/);
    expect(contrast('#596579', '#f1f5f9')).toBeGreaterThanOrEqual(4.5);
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
    expect(css).toMatch(/--color-status-error:\s*#b91c1c/);
    expect(css).toMatch(/--color-status-info:\s*#2563eb/);
    const pairs: Array<[string, string]> = [
      ['#047857', '#f8fafc'],
      ['#b45309', '#f8fafc'],
      ['#b91c1c', '#f8fafc'],
      ['#2563eb', '#f8fafc'],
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
    expect(css).toMatch(/--color-status-info:\s*#60a5fa/);
    for (const fg of ['#34d399', '#fbbf24', '#f87171', '#60a5fa']) {
      expect(contrast(fg, '#0f172a')).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('status surfaces ship per mode (50 shades light, 950 dark)', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-status-success-surface:\s*#ecfdf5/);
    expect(css).toMatch(/--color-status-warning-surface:\s*#fffbeb/);
    expect(css).toMatch(/--color-status-error-surface:\s*#fef2f2/);
    expect(css).toMatch(/--color-status-info-surface:\s*#eff6ff/);
    expect(css).toMatch(/--color-status-success-surface:\s*#022c22/);
    expect(css).toMatch(/--color-status-warning-surface:\s*#451a03/);
    expect(css).toMatch(/--color-status-error-surface:\s*#450a0a/);
    expect(css).toMatch(/--color-status-info-surface:\s*#172554/);
  });

  it('skeleton tokens ship (shimmer fill + glow, both modes)', () => {
    const css = cssOf();
    expect(css).toMatch(/--color-skeleton-base:\s*#e2e8f0/);
    expect(css).toMatch(/--color-skeleton-glow:\s*#cbd5e1/);
    expect(css).toMatch(/--color-skeleton-base:\s*#1e293b/);
    expect(css).toMatch(/--color-skeleton-glow:\s*#334155/);
  });

  it('danger buttons consume var(--color-danger-hover) in components.css (light + dark)', () => {
    const css = readFileSync(componentsCss, 'utf8');
    expect(css).toContain('var(--color-danger)');
    expect(css).toMatch(/button\.danger:hover[^{]*\{[^}]*var\(--color-danger-hover\)/);
    expect(css).toMatch(/html\.dark\s+button\.danger:hover[^{]*\{[^}]*var\(--color-danger-hover\)/);
  });

  for (const app of webApps) {
    it(`${app}: imports tokens.css and hardcodes no palette hexes`, () => {
      const main = readFileSync(join(repo, `apps/${app}/src/main.ts`), 'utf8');
      expect(main).toContain('@faltu/web-tokens/tokens.css');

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

  it('rn-tokens: light colors match tokens.css :root exactly', () => {
    const css = cssOf();
    const map: Array<[string, string]> = [
      ['--color-bg', light.colors.bg],
      ['--color-bg-raised', light.colors.bgRaised],
      ['--color-surface', light.colors.surface],
      ['--color-card-overlay', light.colors.cardOverlay],
      ['--color-text', light.colors.text],
      ['--color-text-strong', light.colors.textStrong],
      ['--color-text-secondary', light.colors.textSecondary],
      ['--color-text-tertiary', light.colors.textTertiary],
      ['--color-text-muted', light.colors.textMuted],
      ['--color-border', light.colors.border],
      ['--color-border-strong', light.colors.borderStrong],
      ['--color-accent', light.colors.accent],
      ['--color-accent-strong', light.colors.accentStrong],
      ['--color-accent-soft', light.colors.accentSoft],
      ['--color-accent-deep', light.colors.accentDeep],
      ['--color-accent-pale', light.colors.accentPale],
      ['--color-danger', light.colors.danger],
      ['--color-danger-hover', light.colors.dangerHover],
      ['--color-status-success', light.colors.statusSuccess],
      ['--color-status-warning', light.colors.statusWarning],
      ['--color-status-error', light.colors.statusError],
      ['--color-status-info', light.colors.statusInfo],
      ['--color-status-success-surface', light.colors.statusSuccessSurface],
      ['--color-status-warning-surface', light.colors.statusWarningSurface],
      ['--color-status-error-surface', light.colors.statusErrorSurface],
      ['--color-status-info-surface', light.colors.statusInfoSurface],
      ['--color-skeleton-base', light.colors.skeletonBase],
      ['--color-skeleton-glow', light.colors.skeletonGlow],
      ['--color-focus-ring', light.colors.focusRing],
      ['--color-scrim', light.colors.scrim],
      ['--color-overlay', light.colors.overlay],
      ['--color-image-scrim', light.colors.imageScrim],
      ['--color-rating', light.colors.rating],
      ['--color-offer', light.colors.offer],
      ['--color-text-on-offer', light.colors.textOnOffer],
      ['--color-text-on-accent-primary', light.colors.textOnAccentPrimary],
      ['--color-text-on-accent-muted-primary', light.colors.textOnAccentMutedPrimary],
      ['--color-text-on-success-fill', light.colors.textOnSuccessFill],
      ['--color-rating-surface', light.colors.ratingSurface],
      ['--color-text-on-accent', light.colors.textOnAccent],
      ['--color-text-on-accent-muted', light.colors.textOnAccentMuted],
      ['--color-shadow', light.colors.shadow],
      ['--color-network-slow', light.colors.networkSlow],
      ['--color-network-offline', light.colors.networkOffline],
    ];
    for (const [varName, value] of map) {
      expect(css).toMatch(new RegExp(`${varName}:\\s*${value.replace(/[.()]/g, '\\$&')}`));
    }
  });

  it('rn-tokens: dark colors match tokens.css html.dark block exactly', () => {
    const css = cssOf();
    const darkBlock = css.slice(css.indexOf('html.dark'));
    const map: Array<[string, string]> = [
      ['--color-bg', dark.colors.bg],
      ['--color-bg-raised', dark.colors.bgRaised],
      ['--color-surface', dark.colors.surface],
      ['--color-text', dark.colors.text],
      ['--color-text-strong', dark.colors.textStrong],
      ['--color-text-secondary', dark.colors.textSecondary],
      ['--color-text-tertiary', dark.colors.textTertiary],
      ['--color-text-muted', dark.colors.textMuted],
      ['--color-border', dark.colors.border],
      ['--color-border-strong', dark.colors.borderStrong],
      ['--color-accent', dark.colors.accent],
      ['--color-danger', dark.colors.danger],
      ['--color-danger-hover', dark.colors.dangerHover],
      ['--color-status-success', dark.colors.statusSuccess],
      ['--color-status-warning', dark.colors.statusWarning],
      ['--color-status-error', dark.colors.statusError],
      ['--color-status-info', dark.colors.statusInfo],
      ['--color-status-success-surface', dark.colors.statusSuccessSurface],
      ['--color-status-warning-surface', dark.colors.statusWarningSurface],
      ['--color-status-error-surface', dark.colors.statusErrorSurface],
      ['--color-status-info-surface', dark.colors.statusInfoSurface],
      ['--color-skeleton-base', dark.colors.skeletonBase],
      ['--color-skeleton-glow', dark.colors.skeletonGlow],
      ['--color-focus-ring', dark.colors.focusRing],
      ['--color-scrim', dark.colors.scrim],
      ['--color-overlay', dark.colors.overlay],
      ['--color-image-scrim', dark.colors.imageScrim],
      ['--color-rating', dark.colors.rating],
      ['--color-offer', dark.colors.offer],
      ['--color-text-on-offer', dark.colors.textOnOffer],
      ['--color-text-on-accent-primary', dark.colors.textOnAccentPrimary],
      ['--color-text-on-accent-muted-primary', dark.colors.textOnAccentMutedPrimary],
      ['--color-text-on-success-fill', dark.colors.textOnSuccessFill],
      ['--color-rating-surface', dark.colors.ratingSurface],
      ['--color-text-on-accent', dark.colors.textOnAccent],
      ['--color-text-on-accent-muted', dark.colors.textOnAccentMuted],
      ['--color-shadow', dark.colors.shadow],
      ['--color-network-slow', dark.colors.networkSlow],
      ['--color-network-offline', dark.colors.networkOffline],
    ];
    for (const [varName, value] of map) {
      expect(darkBlock).toMatch(new RegExp(`${varName}:\\s*${value.replace(/[.()]/g, '\\$&')}`));
    }
  });

  it('rn-tokens: space/radius/z scales match UI_UX_SYSTEM.md', () => {
    expect(light.space).toEqual({ '2xs': 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, '2xl': 48, '3xl': 64 });
    expect(light.radius).toEqual({ none: 0, xs: 4, sm: 6, md: 10, lg: 14, xl: 20, full: 9999 });
    expect(light.z).toEqual({ sticky: 100, header: 200, overlay: 300, sheet: 400, modal: 500, toast: 600, dev: 900 });
    expect(dark.space).toEqual(light.space);
    expect(dark.radius).toEqual(light.radius);
    expect(dark.z).toEqual(light.z);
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
    // badge: single unified rule — no html.dark .badge override (it out-specified
    // .badge.status-* tone rules in dark; P1 audit fix)
    expect(css).not.toMatch(/html\.dark\s+\.badge/);
  });

  it('components.css: dark danger keeps danger bg (html.dark button must not shadow it)', () => {
    const css = readFileSync(componentsCss, 'utf8');
    expect(css).toMatch(/html\.dark\s+button\.danger\s*\{[^}]*var\(--color-danger\)/);
    expect(css).toMatch(/html\.dark\s+button\.danger:hover\s*\{[^}]*var\(--color-danger-hover\)/);
    expect(css.indexOf('button.danger')).toBeLessThan(css.indexOf('html.dark button.danger'));
  });

  it('components.css: badge is one pill, sentence-case rule (no theme drift)', () => {
    const css = readFileSync(componentsCss, 'utf8');
    const start = css.indexOf('.badge {');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    expect(block).toMatch(/border-radius:\s*var\(--radius-full\)/);
    expect(block).toMatch(/background:\s*var\(--color-border\)/);
    expect(block).toMatch(/color:\s*var\(--color-text-secondary\)/);
    expect(block).not.toMatch(/text-transform:\s*uppercase/);
  });

  /* ===== LIQUID GLASS TOKEN TESTS ===== */

  it('glass tokens exist in tokens.css (:root)', () => {
    const css = cssOf();
    const block = glassRoot(css);
    const glassVars = ['--glass-bg', '--glass-bg-strong', '--glass-bg-cart', '--glass-border', '--glass-blur', '--glass-saturate', '--glass-highlight', '--glass-shadow'];
    for (const v of glassVars) {
      expect(block).toContain(`${v}:`);
    }
  });

  it('glass blur capped at 12px (UX rule: blur ≤12px)', () => {
    const css = cssOf();
    const block = glassRoot(css);
    const match = block.match(/--glass-blur:\s*(\d+)px/);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeLessThanOrEqual(12);
  });

  it('glass text-bearing alpha ≥0.85 (UX rule: opaque fill behind text)', () => {
    const css = cssOf();
    const block = glassRoot(css);
    const match = block.match(/--glass-bg-strong:\s*rgba\(\d+,\s*\d+,\s*\d+,\s*([\d.]+)\)/);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThanOrEqual(0.85);
  });

  it('glass cart alpha ≥0.90 (UX rule: near-opaque for sticky cart)', () => {
    const css = cssOf();
    const block = glassRoot(css);
    const match = block.match(/--glass-bg-cart:\s*rgba\(\d+,\s*\d+,\s*\d+,\s*([\d.]+)\)/);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThanOrEqual(0.9);
  });

  it('glass saturate exists and is >1 (prevents gray blur mush)', () => {
    const css = cssOf();
    const block = glassRoot(css);
    const match = block.match(/--glass-saturate:\s*([\d.]+)/);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThan(1);
  });

  it('glass dark mode overrides exist in html.dark block', () => {
    const css = cssOf();
    const darkBlock = glassDark(css);
    expect(darkBlock).toContain('--glass-bg:');
    expect(darkBlock).toContain('--glass-bg-strong:');
    expect(darkBlock).toContain('--glass-bg-cart:');
    expect(darkBlock).toContain('--glass-border:');
    expect(darkBlock).toContain('--glass-blur:');
    expect(darkBlock).toContain('--glass-saturate:');
  });

  it('dark glass-blur matches light (both 10px, not affected by mode)', () => {
    const css = cssOf();
    const rootBlock = glassRoot(css);
    const rootMatch = rootBlock.match(/--glass-blur:\s*(\d+)px/);
    const darkBlock = glassDark(css);
    const darkMatch = darkBlock.match(/--glass-blur:\s*(\d+)px/);
    expect(rootMatch).not.toBeNull();
    expect(darkMatch).not.toBeNull();
    expect(rootMatch![1]).toBe(darkMatch![1]);
  });

  it('dark glass-saturate > light glass-saturate (richer on dark bg)', () => {
    const css = cssOf();
    const rootBlock = glassRoot(css);
    const rootMatch = rootBlock.match(/--glass-saturate:\s*([\d.]+)/);
    const darkBlock = glassDark(css);
    const darkMatch = darkBlock.match(/--glass-saturate:\s*([\d.]+)/);
    expect(rootMatch).not.toBeNull();
    expect(darkMatch).not.toBeNull();
    expect(Number(darkMatch![1])).toBeGreaterThan(Number(rootMatch![1]));
  });

  it('dark glass-border alpha > light glass-border alpha (brighter edge on dark)', () => {
    const css = cssOf();
    const rootBlock = glassRoot(css);
    const rootMatch = rootBlock.match(/--glass-border:\s*rgba\(\d+,\s*\d+,\s*\d+,\s*([\d.]+)\)/);
    const darkBlock = glassDark(css);
    const darkMatch = darkBlock.match(/--glass-border:\s*rgba\(\d+,\s*\d+,\s*\d+,\s*([\d.]+)\)/);
    expect(rootMatch).not.toBeNull();
    expect(darkMatch).not.toBeNull();
    expect(Number(darkMatch![1])).toBeGreaterThan(Number(rootMatch![1]));
  });

  it('@supports not (backdrop-filter) fallback exists in tokens.css', () => {
    const css = cssOf();
    expect(css).toMatch(/@supports\s+not\s+\(backdrop-filter:\s*blur\(1px\)\)/);
    expect(css).toContain('--glass-blur: 0px');
    expect(css).toContain('--glass-saturate: 1');
  });

  it('buyer-web style.css has @supports not (backdrop-filter) for card/progress surfaces', () => {
    const css = readFileSync(join(repo, 'apps/buyer-web/src/style.css'), 'utf8');
    expect(css).toMatch(/@supports\s+not\s+\(backdrop-filter/);
  });

  it('buyer-web style.css has prefers-reduced-transparency: reduce', () => {
    const css = readFileSync(join(repo, 'apps/buyer-web/src/style.css'), 'utf8');
    expect(css).toMatch(/@media\s+\(prefers-reduced-transparency:\s*reduce\)/);
  });

  it('buyer-web style.css has prefers-reduced-motion: reduce for glass animations', () => {
    const css = readFileSync(join(repo, 'apps/buyer-web/src/style.css'), 'utf8');
    expect(css).toMatch(/@media\s+\(prefers-reduced-motion:\s*reduce\)/);
  });
});
