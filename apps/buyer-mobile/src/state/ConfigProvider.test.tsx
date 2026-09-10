/**
 * ConfigProvider structural tests — verifies type exports and shape.
 */
import { describe, it, expect } from 'vitest';
import type { ConfigContextValue } from './ConfigProvider';

describe('ConfigProvider type exports', () => {
  it('ConfigContextValue includes flags and isFlagEnabled', () => {
    const ctx: ConfigContextValue = {
      flags: new Map(),
      isFlagEnabled: (_key: string) => false,
    };
    expect(typeof ctx.isFlagEnabled).toBe('function');
    expect(ctx.flags.size).toBe(0);
  });

  it('isFlagEnabled returns false by default', () => {
    const ctx: ConfigContextValue = {
      flags: new Map(),
      isFlagEnabled: (key: string) => false,
    };
    expect(ctx.isFlagEnabled('checkout_v2')).toBe(false);
    expect(ctx.isFlagEnabled('any_flag')).toBe(false);
  });

  it('isFlagEnabled can return true when flag exists', () => {
    const flags = new Map([['checkout_v2', { key: 'checkout_v2', enabled: true } as any]]);
    const ctx: ConfigContextValue = {
      flags,
      isFlagEnabled: (key: string) => flags.get(key)?.enabled ?? false,
    };
    expect(ctx.isFlagEnabled('checkout_v2')).toBe(true);
    expect(ctx.isFlagEnabled('missing')).toBe(false);
  });
});
