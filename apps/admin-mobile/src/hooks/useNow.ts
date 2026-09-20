import { useEffect, useState } from 'react';

/**
 * Per-component clock. Kept local so a ticking freshness label or incident age
 * repaints only that component, not the screen behind it.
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
