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
