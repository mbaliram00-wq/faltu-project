export function formatPaisa(amountPaisa: number): string {
  if (!Number.isFinite(amountPaisa)) return '—';
  return `₹${(amountPaisa / 100).toFixed(2)}`;
}

export function formatIndianNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-IN');
}

export function shortId(value: string): string {
  return value.slice(0, 8);
}
