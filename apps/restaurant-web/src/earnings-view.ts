export function comparisonPercent(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  const result = (current / previous - 1) * 100;
  return Number.isFinite(result) ? result : null;
}

export function boundedBarPercent(value: number, maximum: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(maximum) || value <= 0 || maximum <= 0) return 0;
  return Math.min(100, value / maximum * 100);
}

export function reportViewKey(subject: string, role: string, storeId: string, days: number): string {
  return JSON.stringify([subject, role, storeId, days]);
}

export function statementOrderCount(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : '—';
}
