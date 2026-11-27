import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'AddressPickerScreen.tsx'), 'utf8');

describe('saved delivery address selection', () => {
  it('exposes a stable selector for the seeded Home address in Maestro flows', () => {
    expect(source).toContain("testID={lines.title.trim().toLowerCase() === 'home' ? 'address-saved-home'");
  });

  it('places saved addresses before the add form for faster repeat checkout', () => {
    const saved = source.indexOf('{/* List */}');
    const form = source.indexOf('{/* Add form */}');
    expect(saved).toBeGreaterThan(-1);
    expect(form).toBeGreaterThan(saved);
    expect(source).toContain('testID="address-add-form"');
  });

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
    expect(add).toContain("toast('error', t('addr.selectionFailed').replace('{error}', errorMessage(e)))");
    expect(add).not.toContain('lat != null && lng != null');
    expect(source).toContain('const fix = await requestLocation({ apply: false, allowLastKnown: false });');
  });

  it('offers native map pin adjustment and syncs explicit current GPS for signed-in buyers', () => {
    expect(source).toContain("import AddressPinMap from '../components/AddressPinMap';");
    expect(source).toContain('testID="address-adjust-map"');
    expect(source).toContain('onConfirm={(point) => {');
    expect(source).toContain('await api.setDeliveryPin(fix.lat, fix.lng);');
    const map = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../components/AddressPinMap.native.tsx'), 'utf8');
    expect(map).toContain('initialRegion={region}');
    expect(map).toContain('onRegionChangeComplete=');
    expect(map).toContain('onConfirm({ lat: region.latitude, lng: region.longitude })');
    expect(map).toContain("Platform.OS !== 'android' || Boolean(androidMapKey)");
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

describe('address picker session ownership', () => {
  it('remounts private address data on credential changes and skips guest address reads', () => {
    expect(source).toContain('<AddressPickerContent key={session.revision}');
    expect(source).toContain('session.token !== token');
    expect(source).toContain('if (!signedIn)');
    expect(source).toContain('if (!active.current || id !== requestId.current) return;');
  });
  it('checks ownership before chained saved-address activation', () => {
    const add = source.slice(source.indexOf('const addAddress = useCallback'), source.indexOf('const removeAddress = useCallback'));
    expect(add).toContain('await load();\n      if (!active.current) return;');
    expect(add).toContain('const activated = await api.useDeliveryPin(saved.id);\n        if (!active.current) return;');
    expect(source).toContain('await api.useDeliveryPin(a.id);\n              if (!active.current) return;');
  });
});
