import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tokensCss = join(repo, 'packages/modules/web-tokens/tokens.css');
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
];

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
    expect(css).not.toContain('#94a3b8');
  });

  it('tokens.css ships a global :focus-visible rule', () => {
    const css = readFileSync(tokensCss, 'utf8');
    expect(css).toMatch(/:focus-visible\s*\{/);
  });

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
});
