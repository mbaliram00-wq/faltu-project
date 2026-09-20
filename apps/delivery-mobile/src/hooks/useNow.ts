import { useEffect, useState } from 'react';

/**
 * Per-component clock. Kept local so an offer countdown or an elapsed label
 * repaints only that component, not the list behind it.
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
