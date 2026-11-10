import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const readSource = (name: string) => readFileSync(join(here, name), 'utf8');

describe('buyer-web checkout address gate', () => {
  it('does not initialize a demo or city-anchor delivery coordinate', () => {
    const main = readSource('../main.ts');
    expect(main).toContain("let pinLat = '';");
    expect(main).toContain("let pinLng = '';");
    expect(main).not.toContain("let pinLat = '28.46'");
    expect(main).not.toContain("let pinLng = '77.03'");
  });

  it('requires a selected, valid address before leaving the address step', () => {
    const main = readSource('../main.ts');
    const start = main.indexOf('nextCheckoutStep: () => {');
    const end = main.indexOf('\n    prevCheckoutStep:', start);
    const action = main.slice(start, end);

    expect(action).toContain('const address = selectedDeliveryAddress();');
    expect(action).toContain('if (!address)');
    expect(action).toContain('return;');
    expect(action).toContain('applySelectedDeliveryAddress(address);');
  });

  it('requires the same saved address before quote or order submission', () => {
    const main = readSource('../main.ts');
    const submit = main.slice(main.indexOf('async function checkoutCartAndPay()'), main.indexOf('function planTotalPaisa'));
    expect(submit).toContain('const deliveryAddress = selectedDeliveryAddress();');
    expect(submit).toContain('if (!deliveryAddress)');
    expect(submit).toContain('Choose a saved delivery address before continuing to payment.');
    expect(submit.indexOf('if (!deliveryAddress)')).toBeLessThan(submit.indexOf('api.quoteCartCheckout(checkoutOptions)'));
    expect(submit).toContain('const options = checkoutQuoteOptions();');
  });

  it('gates buy-now orders and derives coordinates from the selected saved pin', () => {
    const main = readSource('../main.ts');
    const buyNow = main.slice(main.indexOf('async function placeAndPay'), main.indexOf('/** Available add-ons'));
    expect(buyNow).toContain('const deliveryAddress = selectedDeliveryAddress();');
    expect(buyNow).toContain('if (!deliveryAddress)');
    expect(buyNow).toContain('const lat = Number(deliveryAddress.lat);');
    expect(buyNow).toContain('const lng = Number(deliveryAddress.lng);');
    expect(buyNow).not.toContain('Number(pinLat)');
  });

  it('disables Continue and hides invalid saved pins from address selection', () => {
    const page = readSource('CheckoutPage.tsx');
    expect(page).toContain('const validAddresses = addressBook.filter(isValidDeliveryAddress);');
    expect(page).toContain('disabled={current === \'address\' && !canContinueFromAddress}');
    expect(page).toContain('Choose a saved delivery address to continue.');
  });

  it('activates a saved pin through the server before marking it selected', () => {
    const main = readSource('../main.ts');
    const action = main.slice(main.indexOf('selectCheckoutAddress: async'), main.indexOf('nextCheckoutStep: () =>'));
    const addressBook = readSource('AddressBookPage.tsx');

    expect(main).toContain('let addressSelectionRequestId = 0;');
    expect(action).toContain('await client().useDeliveryPin(id);');
    expect(action).toContain('if (requestId !== addressSelectionRequestId) return;');
    expect(action).toContain('clearSelectedDeliveryAddress();');
    expect(action).toContain('if (addressSelectionBusy) return;');
    expect(action).toContain('addressSelectionBusy = true;');
    expect(action).toContain('addressSelectionBusy = false;');
    expect(action.indexOf('await client().useDeliveryPin(id);')).toBeLessThan(action.indexOf('applySelectedDeliveryAddress(current)'));
    expect(addressBook).toContain('Use for delivery');
    // Selection stays busy-gated; a token that is already selected also stays disabled.
    expect(addressBook).toContain('disabled={addressSelectionBusy || selectedAddressId === addr.id}');
    expect(addressBook).toContain('void selectAddress?.(addr.id)');
    const checkout = readSource('CheckoutPage.tsx');
    expect(checkout).toContain('disabled={addressSelectionBusy || addressBookLoading}');
  });

  it('clears the demo fallback when the API has no saved primary pin', () => {
    const main = readSource('../main.ts');
    const start = main.indexOf('async function loadDeliveryPin()');
    const end = main.indexOf('\nasync function loadStores()', start);
    const loader = main.slice(start, end);
    expect(loader).toContain('clearSelectedDeliveryAddress();');
    expect(loader).toContain('never retain demo coordinates');
  });
});
