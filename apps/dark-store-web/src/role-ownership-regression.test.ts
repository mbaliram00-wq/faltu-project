import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

describe('dark-store web role boundary', () => {
  it('does not render floor transition actions in the manager/partner console', () => {
    expect(source).not.toContain('data-pick=');
    expect(source).not.toContain('data-pack=');
    expect(source).not.toContain('Start picking');
    expect(source).not.toContain('Mark packed');
    expect(source).toContain('Waiting for picker');
    expect(source).toContain('Picking in progress');
    expect(source).toContain('Packing in progress');
  });

  it('keeps legal store acceptance visible to partner, manager and admin roles', () => {
    expect(source).toContain("me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin'");
    expect(source).toContain('awaiting store acceptance');
  });
});
