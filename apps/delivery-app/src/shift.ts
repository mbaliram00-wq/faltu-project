/**
 * Shift management helpers — online/offline toggle, shift stats.
 */

export interface ShiftStats {
  onlineHours: number;
  deliveriesCompleted: number;
  earningsPaisa: number;
  avgDeliveryMinutes: number;
  rating: number;
}

export function formatShiftDuration(minutesOnline: number): string {
  const h = Math.floor(minutesOnline / 60);
  const m = minutesOnline % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function shiftStatsDisplay(stats: ShiftStats): string {
  return [
    `Online: ${formatShiftDuration(stats.onlineHours * 60)}`,
    `Deliveries: ${stats.deliveriesCompleted}`,
    `Earnings: ₹${(stats.earningsPaisa / 100).toFixed(0)}`,
    `Avg time: ${stats.avgDeliveryMinutes}min`,
    `Rating: ${stats.rating.toFixed(1)}★`,
  ].join(' · ');
}

export function isShiftActive(startedAt: string | undefined): boolean {
  if (!startedAt) return false;
  const elapsed = Date.now() - new Date(startedAt).getTime();
  return elapsed > 0 && elapsed < 12 * 60 * 60 * 1000; // max 12h shift
}
