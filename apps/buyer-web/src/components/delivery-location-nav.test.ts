import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'NavBar.tsx'), 'utf8') +
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ui', 'LocaleProvider.tsx'), 'utf8');

describe('buyer web location context', () => {
  it('distinguishes browsing city from the selected delivery address', () => {
    expect(source).toContain('Browsing city');
    expect(source).toContain('Delivering to');
    expect(source).toContain('selectedCheckoutAddressId');
    expect(source).toContain('to="/addresses"');
    expect(source).not.toContain('city?.slaMinutes');
  });
});
