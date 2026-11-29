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
  for (const row of rows) {
    if (row.storeId !== storeId || row.productId !== productId ||
        !row.id || seen.has(row.id) || !row.name.trim() ||
        !Number.isSafeInteger(row.pricePaisa) || row.pricePaisa < 0 ||
        typeof row.active !== 'boolean') {
      throw new Error('Invalid add-on options');
    }
    seen.add(row.id);
  }
  return rows.filter((row) => row.active);
}
