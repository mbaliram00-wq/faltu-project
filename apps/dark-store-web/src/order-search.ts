/** Case-insensitive local search for the currently loaded, store-scoped order result set. */
export function matchesOrderSearch(query: string, fields: readonly unknown[]): boolean {
  const needle = query.trim().toLocaleLowerCase('en-IN');
  if (!needle) return true;
  return fields.some((field) => String(field ?? '').toLocaleLowerCase('en-IN').includes(needle));
}
