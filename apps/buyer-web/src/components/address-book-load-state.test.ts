import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const readSource = (name: string) => readFileSync(join(here, name), 'utf8');

describe('buyer-web saved address read recovery', () => {
  it('preserves the last confirmed pins and selected address when refresh fails', () => {
    const main = readSource('../main.ts');
    const start = main.indexOf('async function loadAddressBook()');
    const end = main.indexOf('\nasync function loadCart()', start);
    const loader = main.slice(start, end);
    const catchStart = loader.indexOf('} catch {');
    const finallyStart = loader.indexOf('} finally {', catchStart);
    const failure = loader.slice(catchStart, finallyStart);

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(failure).toContain('addressBookError =');
    expect(failure).not.toContain('addressBook = []');
    expect(failure).not.toContain('clearSelectedDeliveryAddress');
    expect(main).toContain('addressBookError,');
    expect(main).toContain('addressBookLoading,');
  });

  it('shows a retry state instead of presenting a failed read as an empty address book', () => {
    const page = readSource('AddressBookPage.tsx');
    expect(page).toContain('title="Saved locations unavailable"');
    expect(page).toContain('refreshAddressBook?.()');
    expect(page).toContain('Showing the last confirmed list.');
  });

  it('blocks checkout until the saved address list is verified again', () => {
    const page = readSource('CheckoutPage.tsx');
    expect(page).toContain('!addressBookError && !addressBookLoading && isValidDeliveryAddress(selectedAddress)');
    expect(page).toContain('refreshAddressBook?.()');

    const main = readSource('../main.ts');
    expect(main).toContain('if (addressBookError || addressBookLoading)');
  });
});
