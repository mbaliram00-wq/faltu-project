import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'StoreDetailScreen.tsx'), 'utf8');

describe('grocery store hero media', () => {
  it('uses the shared placeholder guard before rendering the remote image', () => {
    expect(source).toContain("import { isPlaceholderImage } from '../utils/mediaTint';");
    expect(source).toContain('{store && !isPlaceholderImage(store.imageUrl) ? (');

  });
});
