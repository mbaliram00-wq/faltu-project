import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'AddressPickerScreen.tsx'), 'utf8');

describe('saved delivery address selection', () => {
  it('waits for server activation before changing local location or navigating back', () => {
    const start = source.indexOf('const choose = async () =>');
    const end = source.indexOf('\n          };', start);
    const choose = source.slice(start, end);
    expect(choose).toContain('await api.useDeliveryPin(a.id);');
    expect(choose).toContain('await setLocation(');
    expect(choose).toContain('navigation.goBack();');
    expect(choose.indexOf('await api.useDeliveryPin(a.id);')).toBeLessThan(choose.indexOf('await setLocation('));
    expect(choose).toContain('catch (e)');
    expect(choose).not.toContain('.catch(() => {})');
  });
});


describe('new delivery address pin integrity', () => {
  it('requires an explicit fresh GPS pin instead of reusing cached buyer coordinates', () => {
    const start = source.indexOf('const addAddress = useCallback');
    const end = source.indexOf('const removeAddress = useCallback', start);
    const add = source.slice(start, end);
    expect(add).toContain('if (!draftPin)');
    expect(add).toContain('draftPin.lat');
    expect(add).toContain('draftPin.lng');
    expect(add).toContain('const activated = await api.useDeliveryPin(saved.id);');
    expect(add).toContain('await setLocation(activated.pin.lat, activated.pin.lng');
    expect(add).toContain("toast('error', `Address saved, but selection failed:");
    expect(add).not.toContain('lat != null && lng != null');
    expect(source).toContain('const fix = await requestLocation({ apply: false });');
  });

  it('collects Bihar locality details without making PIN code mandatory', () => {
    expect(source).toContain('setLocality');
    expect(source).toContain('setLandmark');
    expect(source).toContain('setBlockName');
    expect(source).toContain('setDistrict');
    expect(source).toContain('setPincode');
    expect(source).toContain('if (pincode.trim() &&');
  });
});
