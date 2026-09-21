import { useEffect, useState } from 'react';

/**
 * Per-component 1s clock. Kept per-card so a running timer repaints only that
 * card — a 50-order board must not re-render 50 times a second.
 */
export function useNow(intervalMs = 1000, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, active]);
  return now;
}
