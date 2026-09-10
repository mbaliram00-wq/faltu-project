/**
 * Performance benchmarks — simple timing measurements.
 * P2-12: startup, cart add, checkout funnel tracked via logEvent.
 * ponytail: Date.now() based; no react-native-startup-timing needed for prototype.
 */
import { logEvent } from './logger';

const _marks = new Map<string, number>();

export function mark(name: string): void {
  _marks.set(name, Date.now());
}

export function measure(name: string): number | null {
  const start = _marks.get(name);
  if (start === undefined) return null;
  const durationMs = Date.now() - start;
  _marks.delete(name);
  logEvent('perf.measure', { name, durationMs });
  return durationMs;
}
