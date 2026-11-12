// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'main.ts'), 'utf8');

describe('buyer-web offers come from the server', () => {
  it('renders promos from GET /config/promos instead of a hardcoded offers table', () => {
    expect(source).toContain('client().listPromos()');
    expect(source).toContain('promos.map((p) => p.code)');
    // Codes the server does not know — applying them fails at checkout.
    expect(source).not.toContain('COMBO20');
    expect(source).not.toContain('FIRST100');
    expect(source).not.toContain('SAVE10');
    expect(source).not.toContain('HDFC');
  });

  it('does not invent a served city when the city list is empty', () => {
    expect(source).toContain('No cities loaded');
    expect(source).not.toContain('<option value="gurgaon">');
  });
});
