/** Case-insensitive local search over the loaded store-order result set. */
export function matchesOrderSearch(query: string, fields: readonly unknown[]): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return fields.some((field) =>
    String(field ?? '').toLowerCase().includes(needle),
  );
}
