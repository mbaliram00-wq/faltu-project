import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const seed = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/db/prisma/seed.ts'), 'utf8');

describe('buyer-facing catalog seed copy', () => {
  it('does not persist internal API documentation copy as a product description', () => {
    expect(seed).not.toContain('Seed product used in API.md examples');
    expect(seed).toContain('description: null,');
  });
});
