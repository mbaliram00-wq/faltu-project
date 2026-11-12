// Source-grep test only (reads OrderTrackingScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./OrderTrackingScreen.tsx', import.meta.url), 'utf8');
const loadStart = source.indexOf('const load = useCallback(async () => {');
const loadEnd = source.indexOf('}, [api, orderId]);', loadStart);
const loadSource = source.slice(loadStart, loadEnd);

describe('order tracking refresh reliability', () => {
  it('prevents overlapping poll, refresh and cancellation reloads', () => {
    expect(loadSource).toContain('if (!orderId || loadInFlight.current) return;');
    expect(loadSource).toContain('loadInFlight.current = true;');
    expect(loadSource).toContain('loadInFlight.current = false;');
  });

  it('does not infer a new CREATED state or fetch dispatch after timeline failure', () => {
    const failure = loadSource.indexOf('setError(errorMessage(e));');
    const earlyReturn = loadSource.indexOf('return;', failure);
    const dispatchRead = loadSource.indexOf('api.getDispatchAssignment(orderId)');
    expect(failure).toBeGreaterThan(-1);
    expect(earlyReturn).toBeGreaterThan(failure);
    expect(dispatchRead).toBeGreaterThan(earlyReturn);
  });
});


describe('order tracking stale-state messaging', () => {
  it('tells buyers when a loaded timeline cannot be refreshed and offers retry', () => {
    expect(source).toContain('testID="tracking-stale-error"');
    expect(source).toContain('Live updates are unavailable. Showing the last known order status.');
    expect(source).toContain('accessibilityLabel="Retry order status updates"');
  });
});
