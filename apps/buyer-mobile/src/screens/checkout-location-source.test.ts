import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'CheckoutScreen.tsx'), 'utf8');

describe('checkout destination consistency', () => {
  it('uses the same explicit destination resolver for the displayed pin and serviceability', () => {
    expect(source).toContain('resolveCheckoutLocation(addresses');
    expect(source).toContain('api.raw.checkServiceability({ lat: selected.lat, lng: selected.lng })');
    expect(source).toContain('...(pin?.lat != null && pin?.lng != null ? { lat: Number(pin.lat), lng: Number(pin.lng) } : {})');
    expect(source).toContain('...(pin ? { lat: pin.lat, lng: pin.lng } : {})');
  });
  it('does not fall back to the first saved pin when GPS does not match', () => {
    expect(source).not.toContain('?? addresses[0]');
    expect(source).not.toContain('?? items[0]');
  });
});
