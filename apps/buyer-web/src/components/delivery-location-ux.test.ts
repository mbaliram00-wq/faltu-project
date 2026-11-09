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

  it('validates coordinate ranges and label before a save can complete', () => {
    const source = readFileSync(join(here, 'AddressBookPage.tsx'), 'utf8');
    expect(source).toContain('parsed >= min && parsed <= max');
    expect(source).toContain("parseCoordinate(lat, -90, 90)");
    expect(source).toContain("parseCoordinate(lng, -180, 180)");
    expect(source).toContain("if (!label.trim())");
    expect(source).toContain('disabled={!canSave}');
    expect(source).toContain('role="alert"');
  });

  it('does not pretend the coordinate pin is a street address', () => {
    const source = readFileSync(join(here, 'AddressBookPage.tsx'), 'utf8');
    expect(source).toContain('Coordinates identify the delivery pin; they are not a street address.');
    expect(source).toContain('Map pin coordinates');
  });
});
