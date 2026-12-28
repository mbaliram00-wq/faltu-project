import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('inherits the pinned Gitleaks rules without global exclusions', () => {
  // This file intentionally supports only a default-rule import. Exceptions
  // belong in individually reviewed fingerprints, never an entire path.
  const config = readFileSync(new URL('../.gitleaks.toml', import.meta.url), 'utf8');
  const active = config.split(/\r?\n/).map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  expect(active).toEqual(['[extend]', 'useDefault = true']);
});

it('limits reviewed exceptions to individual historical findings', () => {
  const ignores = readFileSync(new URL('../.gitleaksignore', import.meta.url), 'utf8');
  const fingerprints = ignores.split(/\r?\n/).map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  expect(new Set(fingerprints).size).toBe(fingerprints.length);
  for (const entry of fingerprints) {
    expect(entry).toMatch(/^[a-f0-9]{40}:[a-zA-Z0-9_./-]+:[a-z0-9-]+:[1-9]\d*$/);
  }
});
