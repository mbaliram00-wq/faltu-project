import { describe, it, expect } from 'vitest';
import { liveRegion, fieldLabel, buttonAttrs } from './a11y-attrs.js';

describe('a11y-attrs', () => {
  it('liveRegion returns role=status + aria-atomic=true (the universal pattern)', () => {
    const r = liveRegion('Item added');
    expect(r.attrs.role).toBe('status');
    expect(r.attrs['aria-atomic']).toBe('true');
    expect(r.attrs['aria-live']).toBe('polite');
  });

  it('liveRegion can escalate to assertive for errors', () => {
    const r = liveRegion('Payment failed', true);
    expect(r.attrs['aria-live']).toBe('assertive');
  });

  it('fieldLabel pairs id + htmlFor so <label htmlFor=id> works', () => {
    const f = fieldLabel('email', { required: true });
    expect(f.htmlFor).toBe('email');
    expect(f.id).toBe('email');
    expect(f.required).toBe(true);
  });

  it('fieldLabel surfaces invalid state without changing the id pairing', () => {
    const f = fieldLabel('pincode', { invalid: true, describedById: 'pincode-err' });
    expect(f.invalid).toBe(true);
    expect(f.describedById).toBe('pincode-err');
  });

  it('buttonAttrs defaults to type=button so it does not submit forms accidentally', () => {
    const b = buttonAttrs('Continue');
    expect(b.type).toBe('button');
    expect(b.disabled).toBe(false);
  });

  it('buttonAttrs surfaces aria-pressed for toggle buttons', () => {
    const b = buttonAttrs('Mute', { pressed: true });
    expect(b['aria-pressed']).toBe(true);
  });
});
