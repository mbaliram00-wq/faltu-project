import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

describe('dark-store web acceptance role parity', () => {
  it('offers paid-order acceptance to partner, manager and admin on dashboard', () => {
    expect(source).toContain(
      "ops && o.status === 'PAYMENT_CONFIRMED' && (me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin')",
    );
    expect(source).toContain('awaiting authorized store acceptance');
    expect(source).not.toContain('awaiting manager accept');
  });

  it('offers the same acceptance role set in the orders table', () => {
    expect(source).toContain(
      "showsOpsMutations(surfaceFor(me?.role)) && o.status === 'PAYMENT_CONFIRMED' && (me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin')",
    );
  });

  it('keeps picker and packer actions out of the partner/manager console', () => {
    expect(source).not.toContain('data-pick=');
    expect(source).not.toContain('data-pack=');
    expect(source).toContain('Waiting for picker');
    expect(source).toContain('Picking in progress');
    expect(source).toContain('Packing in progress');
  });
});
