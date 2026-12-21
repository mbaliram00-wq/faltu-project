// Source-grep test only (reads OrderTrackingScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './OrderTrackingScreen.tsx'), 'utf8');
const loadStart = source.indexOf('const load = useCallback(async () => {');
const loadEnd = source.indexOf('}, [api, orderId, token]);', loadStart);
const loadSource = source.slice(loadStart, loadEnd);

describe('order tracking refresh reliability', () => {
  it('prevents overlapping poll, refresh and cancellation reloads', () => {
    expect(loadSource).toContain('if (!orderId || !token || !activeRef.current || loadInFlight.current) return;');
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
    expect(source).toContain("t('tracking.liveUnavailable')");
    expect(source).toContain('accessibilityLabel={t(\'tracking.retry\')}');
  });
});

describe('tracking scope and visibility', () => {
  it('remounts private tracking state for a new order or credential generation', () => {
    expect(source).toContain('session.token !== token');
    expect(source).toContain('<OrderTrackingContent key={JSON.stringify([session.generation, orderId])}');
    expect(source).toContain('if (!token || !orderId) return null;');
    expect(loadSource).toContain('if (!isCurrent()) return;');
  });

  it('polls and ticks only on a foreground, focused screen', () => {
    expect(source).toContain('const visible = focused && foreground');
    expect(source).toContain('if (!visible || !tl || TERMINAL.has(status)) return;');
    expect(source).toContain('if (!visible || !anchor) return;');
    expect(source).toContain("AppState.addEventListener('change'");
  });
});
