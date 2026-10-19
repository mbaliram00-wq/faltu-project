import { describe, it, expect } from 'vitest';
import { outletOnlineSummary } from './labels.js';

describe('outletOnlineSummary', () => {
  it('counts open outlets', () => {
    const r = outletOnlineSummary([{ isOpen: true }, { isOpen: false }, { isOpen: true }]);
    expect(r).toEqual({ total: 3, online: 2 });
  });
  it('empty', () => {
    expect(outletOnlineSummary([])).toEqual({ total: 0, online: 0 });
  });
  it('treats missing isOpen as offline', () => {
    expect(outletOnlineSummary([{ isOpen: undefined }])).toEqual({ total: 1, online: 0 });
  });
});
