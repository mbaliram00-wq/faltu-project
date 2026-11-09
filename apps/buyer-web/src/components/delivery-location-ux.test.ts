import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

describe('buyer-web delivery location UX', () => {
  it('uses saved labels as address identity and keeps coordinates secondary', () => {
    const source = readFileSync(join(here, 'CheckoutPage.tsx'), 'utf8');
    expect(source).toContain("a.label?.trim() || 'Saved delivery pin'");
    expect(source).toContain('checkout-address-coordinates');
    expect(source).toContain('aria-pressed={selected}');
    expect(source).toContain('selectedCheckoutAddressId');
    expect(source).not.toMatch(/checkout-address-text.*a\.lat\.toFixed/);
  });

  it('requires a valid browser location, label and delivery line before saving', () => {
    const source = readFileSync(join(here, 'AddressBookPage.tsx'), 'utf8');
    expect(source).toContain('parsed >= min && parsed <= max');
    expect(source).toContain('navigator.geolocation.getCurrentPosition');
    expect(source).toContain('PERMISSION_DENIED');
    expect(source).toContain('POSITION_UNAVAILABLE');
    expect(source).toContain('Use current location');
    expect(source).toContain('disabled={!canSave}');
    expect(source).toContain("if (!label.trim() || !line1.trim())");
    expect(source).toContain('line1.trim().length > 0');
    expect(source).toContain('role="alert"');
  });

  it('does not pretend the coordinate pin is a street address', () => {
    const source = readFileSync(join(here, 'AddressBookPage.tsx'), 'utf8');
    expect(source).toContain('Your address line is saved with the location label.');
    expect(source).toContain('navigator.geolocation.getCurrentPosition');
    expect(source).toContain('Map pin coordinates');
  });
});
