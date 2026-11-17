/** Stock mutations require a successful level read for the currently selected store. */
export function canMutateStock(synced: boolean, hasStore: boolean, error: string): boolean {
  return synced && hasStore && error.length === 0;
}

/** A scanned count/restock is blocked until that exact product's level is confirmed. */
export function canMutateScannedProduct(level: unknown, error: string): boolean {
  return level !== null && level !== undefined && error.length === 0;
}
