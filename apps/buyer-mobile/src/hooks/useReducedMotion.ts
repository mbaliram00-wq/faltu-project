import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Tracks the OS reduce-motion setting; defaults to false until read. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    const read = AccessibilityInfo?.isReduceMotionEnabled;
    if (typeof read === 'function') {
      void Promise.resolve(read())
        .then((value) => { if (active) setReduced(Boolean(value)); })
        .catch(() => undefined);
    }
    const subscription = AccessibilityInfo?.addEventListener?.('reduceMotionChanged', (value: boolean) => {
      setReduced(Boolean(value));
    });
    return () => {
      active = false;
      subscription?.remove?.();
    };
  }, []);
  return reduced;
}
