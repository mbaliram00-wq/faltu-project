import { describe, it, expect } from 'vitest';
import { addressBook } from './address-book.js';

describe('address book', () => {
  const home = {
    id: 'a1',
    label: 'Home',
    addressLine: '12 Sector 14',
    city: 'Gurugram',
    pincode: '122001',
    updatedAt: '2026-08-01T10:00:00Z',
  };
  const work = {
    id: 'a2',
    label: 'Work',
    addressLine: 'Cyber Hub',
    city: 'Gurugram',
    pincode: '122002',
    updatedAt: '2026-08-20T10:00:00Z',
  };

  it('picks the most recently updated address as default', () => {
    const v = addressBook([home, work], '2026-08-25T10:00:00Z');
    expect(v.defaultId).toBe('a2');
    expect(v.statusText).toBe('2 saved addresses');
  });

  it('renders a singular copy when exactly one address is saved', () => {
    const v = addressBook([home], '2026-08-25T10:00:00Z');
    expect(v.defaultId).toBe('a1');
    expect(v.statusText).toBe('1 saved address');
  });

  it('returns null default + actionable copy when the book is empty', () => {
    const v = addressBook([], '2026-08-25T10:00:00Z');
    expect(v.defaultId).toBeNull();
    expect(v.statusText).toMatch(/add one to checkout/i);
  });

  it('drops future-dated entries — clock skew should not invent defaults', () => {
    const future = { ...work, updatedAt: '2099-01-01T00:00:00Z' };
    const v = addressBook([home, future], '2026-08-25T10:00:00Z');
    expect(v.defaultId).toBe('a1');
  });
});
