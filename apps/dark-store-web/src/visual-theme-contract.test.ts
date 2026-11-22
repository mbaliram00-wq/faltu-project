import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';

async function readStyleSource(): Promise<string> {
  const candidates = [
    join(process.cwd(), 'src/style.css'),
    join(process.cwd(), 'apps/dark-store-web/src/style.css'),
  ];
  for (const candidate of candidates) {
    try { return await readFile(candidate, 'utf8'); } catch { /* try repository-root path */ }
  }
  throw new Error('dark-store-web src/style.css not found');
}

describe('dark-store web visual theme contract', () => {
  it('does not override the shared Faltu palette with a competitor-style floor palette', async () => {
    const source = await readStyleSource();
    expect(source).not.toMatch(/#F8CB46|#E6B423|#F6F3EA|#FDFCF8/i);
    expect(source).not.toContain('--color-accent: #');
    expect(source).toContain('background:var(--color-accent)');
    expect(source).toContain('color:var(--color-text-on-accent-primary)');
    expect(source).toContain('box-shadow: var(--shadow-sm)');
    expect(source).toContain('border-radius: var(--radius-lg, 14px)');
  });
});
