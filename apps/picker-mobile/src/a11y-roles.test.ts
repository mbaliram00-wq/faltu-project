/// <reference types="node" />
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * React Native only accepts a fixed set of `accessibilityRole` values. An unknown
 * value is NOT a type error (the prop is `string` at the JSX boundary) and is NOT
 * caught by tsc — it throws at runtime, in the frame that renders the node, taking
 * the whole screen down. `listitem` is the one we shipped; this pins the set.
 */
const VALID_RN_ROLES = new Set([
  'none', 'button', 'link', 'search', 'image', 'keyboardkey', 'text', 'adjustable',
  'imagebutton', 'header', 'summary', 'alert', 'checkbox', 'combobox', 'menu',
  'menubar', 'menuitem', 'progressbar', 'radio', 'radiogroup', 'scrollbar',
  'spinbutton', 'switch', 'tab', 'tablist', 'timer', 'toolbar', 'list', 'grid',
]);

// Resolved from this file: the root vitest run keeps cwd at the repo root.
const APPS_ROOT = new URL('../..', import.meta.url).pathname;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx|ts)$/.test(name) && !/\.test\.(tsx|ts)$/.test(name)) out.push(full);
  }
  return out;
}

function reactNativeApps(): string[] {
  return readdirSync(APPS_ROOT)
    .filter((name) => name.endsWith('-mobile'))
    .filter((name) => existsSync(join(APPS_ROOT, name, 'src')));
}

describe('accessibilityRole values are valid for React Native', () => {
  const rolePattern = /accessibilityRole=["']([^"']+)["']/g;

  for (const app of reactNativeApps()) {
    it(`${app} uses only known roles`, () => {
      const offenders: string[] = [];
      for (const file of walk(join(APPS_ROOT, app, 'src'))) {
        const source = readFileSync(file, 'utf8');
        for (const match of source.matchAll(rolePattern)) {
          if (!VALID_RN_ROLES.has(match[1])) offenders.push(`${file}: ${match[1]}`);
        }
      }
      expect(offenders, `unknown React Native accessibilityRole value(s):\n${offenders.join('\n')}`).toEqual([]);
    });
  }
});
