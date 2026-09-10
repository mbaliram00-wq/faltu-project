import { describe, it, expect } from 'vitest';
import { loading, ready, empty, error, isLoading, isReady, isEmpty, isError } from './screen-states.js';

describe('screen state machine', () => {
  it('loading() produces kind=loading with screenId in statusText', () => {
    const s = loading('Home');
    expect(s.kind).toBe('loading');
    expect(s.statusText).toBe('Loading Home');
  });

  it('ready() carries data and a default status', () => {
    const s = ready('Cart', { items: 3 });
    expect(s.kind).toBe('ready');
    expect(isReady(s)).toBe(true);
    expect((s as { data: { items: number } }).data.items).toBe(3);
  });

  it('empty() pairs screen with an EmptyKind', () => {
    const s = empty('Orders', 'orders');
    expect(s.kind).toBe('empty');
    if (s.kind === 'empty') expect(s.emptyKind).toBe('orders');
  });

  it('error() carries code + message for the error envelope', () => {
    const s = error('Checkout', 'PAYMENT_DECLINED', 'Card was declined');
    expect(s.kind).toBe('error');
    if (s.kind === 'error') expect(s.code).toBe('PAYMENT_DECLINED');
  });

  it('predicate helpers return false for the wrong kind', () => {
    const s = ready('Home', null);
    expect(isLoading(s)).toBe(false);
    expect(isEmpty(s)).toBe(false);
    expect(isError(s)).toBe(false);
    expect(isReady(s)).toBe(true);
  });

  it('all variants carry a statusText for the live region', () => {
    expect(loading('Cart').statusText.length).toBeGreaterThan(0);
    expect(ready('Cart', null).statusText.length).toBeGreaterThan(0);
    expect(empty('Cart', 'cart').statusText.length).toBeGreaterThan(0);
    expect(error('Cart', 'X', 'y').statusText.length).toBeGreaterThan(0);
  });
});
