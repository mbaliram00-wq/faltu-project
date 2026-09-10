import { describe, it, expect } from 'vitest';
import { textField, selectField, isFieldValid } from './form-field.js';

describe('form field', () => {
  it('textField pairs id and describedById for aria wiring', () => {
    const f = textField('email', 'Email', '');
    expect(f.id).toBe('email');
    expect(f.describedById).toBe('email-msg');
  });

  it('textField rejects empty labels', () => {
    expect(() => textField('x', '', '')).toThrow();
  });

  it('textField rejects labels over 40 chars', () => {
    expect(() => textField('x', 'A'.repeat(41), '')).toThrow();
  });

  it('isFieldValid returns false for empty required fields', () => {
    const f = textField('email', 'Email', '', { required: true });
    expect(isFieldValid(f)).toBe(false);
  });

  it('isFieldValid returns true for filled non-required fields', () => {
    const f = textField('email', 'Email', 'a@b.com');
    expect(isFieldValid(f)).toBe(true);
  });

  it('selectField requires at least one option', () => {
    expect(() => selectField('pin', 'Pincode', '', [])).toThrow();
  });

  it('selectField propagates options', () => {
    const opts = [{ value: 'card', label: 'Card' }, { value: 'upi', label: 'UPI' }];
    const f = selectField('pay', 'Payment method', 'upi', opts, { required: true });
    expect(f.kind).toBe('select');
    expect(f.options.length).toBe(2);
    expect(isFieldValid(f)).toBe(true);
  });

  it('invalid flag makes isFieldValid false even when filled', () => {
    const f = textField('email', 'Email', 'a@b.com', { invalid: true });
    expect(isFieldValid(f)).toBe(false);
  });
});
