/**
 * Breakpoint observer for responsive layout adjustments.
 * ponytail: matchMedia + listener, no resize-loop polling.
 */

export type Breakpoint = 'mobile' | 'tablet' | 'desktop';

export function currentBreakpoint(): Breakpoint {
  if (window.matchMedia('(min-width: 1024px)').matches) return 'desktop';
  if (window.matchMedia('(min-width: 768px)').matches) return 'tablet';
  return 'mobile';
}

export function onBreakpointChange(cb: (bp: Breakpoint) => void): () => void {
  const mq = window.matchMedia('(min-width: 1024px)');
  const mqTablet = window.matchMedia('(min-width: 768px)');
  const handler = () => cb(currentBreakpoint());
  mq.addEventListener('change', handler);
  mqTablet.addEventListener('change', handler);
  return () => {
    mq.removeEventListener('change', handler);
    mqTablet.removeEventListener('change', handler);
  };
}
