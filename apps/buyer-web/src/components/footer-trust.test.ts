import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'Footer.tsx'), 'utf8');

describe('buyer web footer trust', () => {
  it('does not promise a universal ten-minute delivery time', () => {
    expect(source).toContain('Availability and delivery times depend on your location and store.');
    expect(source).not.toContain('10-minute delivery');
  });
  it('does not render inert legal labels without approved destinations', () => {
    expect(source).not.toContain('Terms of Service');
    expect(source).not.toContain('Privacy Policy');
  });
});
