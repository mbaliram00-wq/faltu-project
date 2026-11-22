import { describe, expect, it } from 'vitest';
import { assertTenderAvailable } from './tender-availability.js';

describe('prepaid availability fail-closed gate', () => {
  it('rejects PREPAID before attempting checkout when PSP is unavailable', () => {
    expect(() => assertTenderAvailable('PREPAID', false))
      .toThrow('Online payments are temporarily unavailable');
  });

  it('treats omitted legacy tender as PREPAID and rejects it', () => {
    expect(() => assertTenderAvailable(undefined, false))
      .toThrow('Online payments are temporarily unavailable');
  });

  it('allows COD without a PSP', () => {
    expect(() => assertTenderAvailable('COD', false)).not.toThrow();
  });

  it('permits prepaid only behind an explicit sandbox provider flag', () => {
    expect(() => assertTenderAvailable('PREPAID', true)).not.toThrow();
    expect(() => assertTenderAvailable(undefined, true)).not.toThrow();
  });
});
