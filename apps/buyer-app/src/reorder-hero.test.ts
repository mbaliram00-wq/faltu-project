import { describe, it, expect } from 'vitest';
import { pickReorderSource } from './reorder-card.js';
import { cartStockForLines, stepperState } from './cart-stepper.js';

describe('pickReorderSource — reorder-first home (S1.2)', () => {
  const o = (id: string, status: string, items: number) => ({
    id,
    status,
    totalPaisa: 100,
    items: items > 0 ? Array.from({ length: items }, (_, i) => ({ productId: `${id}-p${i}`, quantity: 1 })) : [],
  });

  it('prefers the newest DELIVERED order with items', () => {
    const orders = [o('a', 'IN_TRANSIT', 2), o('b', 'DELIVERED', 3), o('c', 'DELIVERED', 1)];
    expect(pickReorderSource(orders)?.id).toBe('b');
  });

  it('falls back to the newest order with items when none delivered', () => {
    const orders = [o('a', 'PAYMENT_CONFIRMED', 0), o('b', 'IN_TRANSIT', 2)];
    expect(pickReorderSource(orders)?.id).toBe('b');
  });

  it('returns null when no order has items', () => {
    expect(pickReorderSource([o('a', 'DELIVERED', 0)])).toBeNull();
    expect(pickReorderSource([])).toBeNull();
  });

  it('builds a valid reorder card from the picked source', () => {
    const src = pickReorderSource([o('b', 'DELIVERED', 3)])!;
    expect(src.items).toHaveLength(3);
  });
});

describe('stepperState — CartQuantityStepper morph (UI_UX_SYSTEM §Domain Components)', () => {
  it('renders add mode when the product is not in the cart', () => {
    const s = stepperState({ available: 5 }, 0);
    expect(s.mode).toBe('add');
    expect(s.qty).toBe(0);
    expect(s.caption).toBe('');
  });

  it('renders stepper mode with both directions free mid-range', () => {
    const s = stepperState({ available: 5 }, 2);
    expect(s.mode).toBe('stepper');
    expect(s.canDec).toBe(true);
    expect(s.canInc).toBe(true);
    expect(s.caption).toBe('');
  });

  it('disables increment at the stock limit with an "only X left" caption', () => {
    const s = stepperState({ available: 3 }, 3);
    expect(s.canInc).toBe(false);
    expect(s.caption).toBe('Only 3 left');
  });

  it('allows decrement at qty 1 (dec to 0 removes the line)', () => {
    const s = stepperState({ available: 5 }, 1);
    expect(s.canDec).toBe(true);
  });

  it('treats unknown stock as unbounded', () => {
    const s = stepperState({ available: null }, 10);
    expect(s.canInc).toBe(true);
    expect(s.caption).toBe('');
  });

  it('caps quantity display at 99', () => {
    const s = stepperState({ available: null }, 99);
    expect(s.canInc).toBe(false);
  });
});

describe('cart availability by occurrence', () => {
  const items = [{ productId: 'pack', quantity: 2 }, { productId: 'pack', quantity: 1 }];
  const cart = { storeId: 'shop', items };
  const check = (units: number) => ({
    storeId: 'shop', ok: units >= 3,
    lines: items.map((item, index) => ({
      ...item, available: units - (index ? 2 : 0), ok: units >= (index ? 3 : 2),
    })),
  });

  it.each([[3, 2, 1], [2, 2, 0], [4, 3, 2]])('keeps repeated packs separate with %i units', (units, first, second) => {
    const stock = check(units);
    const result = cartStockForLines(cart, stock)!;
    expect(result.lines.map(line => line.available)).toEqual([first, second]);
    expect(result.lines.every(line => line.quantity <= line.available!)).toBe(units >= 3);
    expect(result.lines.map(line => stepperState(line, line.quantity).canInc)).toEqual([units > 3, units > 3]);
    expect(stock.lines[0]!.available).toBe(units);
  });

  it('ignores a stale outlet, changed quantities, missing lines and unconfirmed null counts', () => {
    const stock = check(3);
    expect(cartStockForLines({ ...cart, storeId: 'other' }, stock)).toBeNull();
    expect(cartStockForLines({ ...cart, items: [...items].reverse() }, stock)).toBeNull();
    expect(cartStockForLines(cart, { ...stock, lines: [] })).toBeNull();
    const menu = { ...stock, lines: stock.lines.map(line => ({ ...line, available: null })) };
    expect(cartStockForLines(cart, menu)).toEqual(menu);
    menu.lines[0]!.ok = false;
    expect(cartStockForLines(cart, menu)).toBeNull();
  });
});
