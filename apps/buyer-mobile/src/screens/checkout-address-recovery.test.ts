// Source-grep test only (reads CheckoutScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './CheckoutScreen.tsx'), 'utf8');
const loadStart = source.indexOf('const loadPins = useCallback(async () => {');
const loadEnd = source.indexOf('  useFocusEffect(', loadStart);
const loadSource = source.slice(loadStart, loadEnd);

describe('checkout address verification recovery', () => {
  it('does not treat a failed address or serviceability request as out of range', () => {
    expect(loadSource).toContain('setServiceable(null);');
    expect(loadSource).toContain('setPinsLoadError(errorMessage(e));');
    expect(loadSource).not.toContain('setServiceable(false);');
  });

  it('distinguishes a verified empty address book from a failed read', () => {
    expect(source).toContain('pinsLoaded && !pinsLoadError && !pin');
    expect(source).toContain('pinsLoaded && !pinsLoadError && pin && serviceable === null');
    expect(source).toContain('checkout-address-error');
    expect(source).toContain("t('checkout.checkingAddress')");
  });

  it('provides a retry for address and serviceability verification', () => {
    expect(source).toContain('onPress={() => void loadPins()}');
    expect(source).toContain('testID="checkout-address-retry"');
    expect(source).toContain("t('checkout.retryAddress')");
  });
});
