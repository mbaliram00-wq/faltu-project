/**
 * Address book — pick a saved delivery address at checkout (or add a new one).
 * The screen is the consumer of CHECKOUT_SECTIONS.address.requiredFields; this
 * module just owns the view-model + selection rule (default = most-recent).
 */

export interface SavedAddress {
  id: string;
  label: string;
  addressLine: string;
  city: string;
  pincode: string;
  /** ISO timestamp; most recent wins as default. */
  updatedAt: string;
}

export interface AddressBookScreen {
  addresses: SavedAddress[];
  defaultId: string | null;
  /** Stable status text for `role="status" aria-atomic="true"`. */
  statusText: string;
}

export function addressBook(addresses: SavedAddress[], now: string = new Date().toISOString()): AddressBookScreen {
  const cutoff = new Date(now).getTime();
  const sorted = [...addresses].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  const valid = sorted.filter((a) => new Date(a.updatedAt).getTime() <= cutoff);
  if (valid.length === 0) {
    return { addresses: [], defaultId: null, statusText: 'No saved addresses — add one to checkout' };
  }
  const defaultId = valid[0]!.id;
  return {
    addresses: valid,
    defaultId,
    statusText: valid.length === 1 ? '1 saved address' : `${valid.length} saved addresses`,
  };
}
