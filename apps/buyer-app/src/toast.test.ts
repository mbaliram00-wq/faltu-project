import { describe, it, expect } from 'vitest';
import { toast, isToastListValid } from './toast.js';

describe('toast', () => {
  it('toast assigns a unique id', () => {
    const a = toast('success', 'Added to cart');
    const b = toast('success', 'Added to cart');
    expect(a.id).not.toBe(b.id);
  });

  it('toast uses assertive copy for errors', () => {
    const t = toast('error', 'Payment failed');
    expect(t.statusText).toBe('Error: Payment failed');
  });

  it('toast uses default duration per kind', () => {
    expect(toast('success', 'x').durationMs).toBe(2000);
    expect(toast('error', 'x').durationMs).toBe(5000);
  });

  it('toast duration override is respected', () => {
    const t = toast('info', 'x', { durationMs: 0 });
    expect(t.durationMs).toBe(0);
  });

  it('isToastListValid caps visible toasts at 3', () => {
    const ts = [toast('info', 'a'), toast('info', 'b'), toast('info', 'c')];
    expect(isToastListValid(ts)).toBe(true);
    const tooMany = [...ts, toast('info', 'd')];
    expect(isToastListValid(tooMany)).toBe(false);
  });

  it('isToastListValid rejects negative durations', () => {
    const t = { ...toast('info', 'x'), durationMs: -1 };
    expect(isToastListValid([t])).toBe(false);
  });
});
