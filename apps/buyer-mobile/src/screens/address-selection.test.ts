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
  it('acquires a fresh GPS fix before saving a new address', () => {
    const start = source.indexOf('const addAddress = useCallback(async () =>');
    const end = source.indexOf('\n  const removeAddress', start);
    const add = source.slice(start, end);
    expect(add).toContain('const fix = await requestLocation();');
    expect(add).toContain('api.addDeliveryPin(fix.lat, fix.lng');
    expect(add).not.toContain('lat != null && lng != null ? { lat, lng }');
    expect(source).toContain('typed text is not automatically geocoded');
  });

});
