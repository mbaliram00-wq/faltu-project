import { describe, it, expect } from 'vitest';
import { createOrderSchema, updateStatusSchema } from './validators.js';

describe('createOrderSchema', () => {
  it('accepts valid input', () => {
    const input = {
      buyerId: crypto.randomUUID(),
      storeId: crypto.randomUUID(),
      items: [{ productId: crypto.randomUUID(), quantity: 2 }],
    };
    const result = createOrderSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it('rejects empty items', () => {
    const input = { buyerId: crypto.randomUUID(), storeId: crypto.randomUUID(), items: [] };
    const result = createOrderSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects non-positive quantity', () => {
    const input = {
      buyerId: crypto.randomUUID(),
      storeId: crypto.randomUUID(),
      items: [{ productId: crypto.randomUUID(), quantity: 0 }],
    };
    const result = createOrderSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects missing buyerId', () => {
    const input = { storeId: crypto.randomUUID(), items: [{ productId: crypto.randomUUID(), quantity: 1 }] };
    const result = createOrderSchema.safeParse(input);
    expect(result.success).toBe(false);
  });
});

describe('updateStatusSchema', () => {
  it('accepts valid status', () => {
    const result = updateStatusSchema.safeParse({ status: 'DELIVERED' });
    expect(result.success).toBe(true);
  });

  it('rejects invalid status', () => {
    const result = updateStatusSchema.safeParse({ status: 'INVALID' });
    expect(result.success).toBe(false);
  });
});
