export interface AddonChoice {
  id: string;
  storeId: string;
  productId: string;
  name: string;
  pricePaisa: number;
  active: boolean;
}

/** Reject malformed or mismatched responses instead of treating them as no options. */
export function activeAddonChoices<T extends AddonChoice>(rows: readonly T[], storeId: string, productId: string): T[] {
  const seen = new Set<string>();
  const activeNames = new Set<string>();
  for (const row of rows) {
    if (row.storeId !== storeId || row.productId !== productId ||
        !row.id || seen.has(row.id) || !row.name.trim() ||
        !Number.isSafeInteger(row.pricePaisa) || row.pricePaisa < 0 ||
        typeof row.active !== 'boolean') {
      throw new Error('Invalid add-on options');
    }
    seen.add(row.id);
    // The server resolves selected add-ons by exact active name, not by ID.
    if (row.active) {
      if (activeNames.has(row.name)) throw new Error('Ambiguous active add-on name');
      activeNames.add(row.name);
    }
  }
  return rows.filter((row) => row.active);
}

/** A selected option must retain its original ID, name and integer-paisa price. */
export function selectedAddonsUnchanged(
  selected: readonly { name: string; pricePaisa: number }[],
  original: readonly AddonChoice[],
  fresh: readonly AddonChoice[],
): boolean {
  const seen = new Set<string>();
  return selected.every((choice) => {
    if (seen.has(choice.name)) return false;
    seen.add(choice.name);
    const before = original.find((row) => row.active && row.name === choice.name);
    return !!before && before.pricePaisa === choice.pricePaisa && fresh.some((row) =>
      row.active && row.id === before.id && row.name === before.name && row.pricePaisa === before.pricePaisa);
  });
}
