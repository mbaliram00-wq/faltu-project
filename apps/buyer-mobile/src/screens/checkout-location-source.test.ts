import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'CheckoutScreen.tsx'), 'utf8');

describe('checkout destination consistency', () => {
  it('uses one exact destination for display, availability, quote and order', () => {
    expect(source).toContain('resolveCheckoutLocation(addresses');
    expect(source).toContain('lat: selected.lat');
    expect(source).toContain('lng: selected.lng');
    expect(source).toContain('storeId: String(cart.storeId)');

    expect(source).toContain('...(pin?.lat != null && pin?.lng != null ? { lat: Number(pin.lat), lng: Number(pin.lng) } : {})');
    expect(source).toContain('...(pin ? { lat: pin.lat, lng: pin.lng } : {})');
  });
  it('does not fall back to the first saved pin when GPS does not match', () => {
    expect(source).not.toContain('?? addresses[0]');
    expect(source).not.toContain('?? items[0]');
  });
  it('fences stale address/serviceability responses', () => {
    expect(source).toContain('if (requestId !== pinsRequestId.current) return;');
  });
  it('hides prior verification immediately on address, store or session change', () => {
    expect(source).toContain('addressReadScope === addressScope');
    expect(source).toContain('const pinsLoaded = addressReadCurrent && pinsLoadedResult');
    expect(source).toContain('const serviceable = addressReadCurrent ? serviceableResult : null');
    expect(source).toContain('const addresses = addressReadCurrent ? addressResults : EMPTY_SAVED_PINS');
    expect(source).toContain('[token, authLoading, cart?.userId, cart?.storeId, locLat, locLng, locLabel]');
  });
  it('invalidates pending address reads on blur or unmount and refuses unauthenticated reads', () => {
    expect(source).toContain('if (!token || authLoading || !cart?.storeId) return;');
    expect(source).toContain('pinsRequestId.current += 1;');
    expect(source).toContain('setAddressReadScope(null);');
    expect(source).toContain('setAddressReadScope(addressScope);');
  });
});

