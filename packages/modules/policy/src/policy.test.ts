import { describe, it, expect } from 'vitest';
import { staticDecision } from './index.js';

describe('staticDecision', () => {
  it('allows roles in the matrix', () => {
    expect(staticDecision('admin', 'orders', 'create', ['admin', 'manager']).allowed).toBe(true);
  });
  it('denies roles outside the matrix', () => {
    expect(staticDecision('rider', 'orders', 'create', ['admin', 'manager']).allowed).toBe(false);
  });
});
