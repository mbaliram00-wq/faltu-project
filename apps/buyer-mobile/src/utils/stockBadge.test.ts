import { describe, expect, it } from 'vitest';
import { stockBadge } from './stockBadge';

describe('stockBadge', () => {
  it('in-stock when stock > 3', () => {
    const b = stockBadge(10);
    expect(b.state).toBe('in-stock');
    expect(b.label).toBe('In stock');
    expect(b.tone).toBe('success');
  });

  it('low when stock 1-3', () => {
    const b = stockBadge(2);
    expect(b.state).toBe('low');
    expect(b.label).toBe('Only 2 left');
    expect(b.tone).toBe('warning');
  });

  it('low at exactly 3', () => {
    const b = stockBadge(3);
    expect(b.state).toBe('low');
    expect(b.label).toBe('Only 3 left');
  });

  it('oos when stock 0', () => {
    const b = stockBadge(0);
    expect(b.state).toBe('oos');
    expect(b.label).toBe('Unavailable');
    expect(b.tone).toBe('danger');
  });

  it('back-soon when stock 0 with restockEta', () => {
    const b = stockBadge(0, 'tomorrow morning');
    expect(b.state).toBe('back-soon');
    expect(b.label).toBe('Back soon');
    expect(b.ariaLabel).toContain('tomorrow morning');
    expect(b.tone).toBe('info');
  });

  it('oos takes priority over low when stock is 0', () => {
    const b = stockBadge(0);
    expect(b.state).toBe('oos');
  });
});
