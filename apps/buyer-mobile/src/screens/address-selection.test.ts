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
