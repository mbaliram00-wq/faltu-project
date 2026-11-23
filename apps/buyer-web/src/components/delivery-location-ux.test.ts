// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const readSource = (name: string) => readFileSync(join(here, name), 'utf8');

describe('buyer-web delivery location UX', () => {
  it('uses browser geolocation instead of a hard-coded default delivery pin', () => {
    const source = readSource('AddressBookPage.tsx');
    expect(source).toContain('navigator.geolocation.getCurrentPosition');
    expect(source).toContain('PERMISSION_DENIED');
    expect(source).toContain('POSITION_UNAVAILABLE');
    expect(source).toContain('timeout: 12000');
    expect(source).toContain('useState<number | null>(null)');
    expect(source).not.toContain('28.46');
    expect(source).not.toContain('77.03');
  });

  it('requires a label, delivery line and valid location before saving', () => {
    const source = readSource('AddressBookPage.tsx');
    expect(source).toContain('line1.trim().length > 0');
    expect(source).toContain('parsedLat !== null && parsedLng !== null');
    expect(source).toContain('disabled={!canSave}');
    expect(source).toContain("if (!label.trim() || !line1.trim())");
    expect(source).toContain('role="alert"');
    expect(source).toContain('await saveAddress({ lat: parsedLat, lng: parsedLng, label: savedLabel })');
  });

  it('composes and displays the saved address using the existing pin label contract', () => {
    const source = readSource('AddressBookPage.tsx');
    expect(source).toContain('function composePinLabel(label: string, line1: string)');
    expect(source).toContain('return value.slice(0, 80)');
    expect(source).toContain('addr.label?.includes(\' — \')');
    expect(source).toContain('Map pin coordinates');
  });

  it('shows the selected delivery pin in checkout and keeps coordinates secondary', () => {
    const source = readSource('CheckoutPage.tsx');
    expect(source).toContain("a.label?.trim() || label('checkout.savedPin')");
    expect(source).toContain('checkout-address-coordinates');
    expect(source).toContain('aria-pressed={selected}');
    expect(source).toContain('selectedCheckoutAddressId');
    expect(source).not.toMatch(/checkout-address-text.*a\\.lat\\.toFixed/);
  });

  it('keeps promo input controlled and does not advertise a no-op apply action', () => {
    const source = readSource('CheckoutPage.tsx');
    expect(source).toContain('value={promoCode}');
    expect(source).toContain('onChange={(e) => setPromo?.(e.target.value)}');
    expect(source).toContain("label('checkout.checkedAtCheckout')");
    expect(source).not.toContain('Apply at pay');
  });
});
