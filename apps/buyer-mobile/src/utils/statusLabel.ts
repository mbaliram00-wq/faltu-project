export function statusLabel(status: string): string {
  const s = status.replace(/_/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;
}

/** Prefer the selected app locale, but retain a readable fallback for new server statuses. */
export function localizedStatusLabel(status: string, translate: (key: string) => string): string {
  const key = `status.${status}`;
  const translated = translate(key);
  return translated === key ? statusLabel(status) : translated;
}
