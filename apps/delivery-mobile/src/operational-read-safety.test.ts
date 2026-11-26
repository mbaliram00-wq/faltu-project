import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./useRiderData.ts', import.meta.url), 'utf8');

describe('rider read lifecycle wiring', () => {
  it('scopes the full reload to the token and latest request', () => {
    const start = source.indexOf('const reload = useCallback(async () => {');
    const end = source.indexOf('// Boot:', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toContain('if (!session) return;');
    expect(body).toContain('tokenRef.current === session && requestId === reloadRequestId.current');
    expect(body).toContain('if (!isCurrent()) return;\n    setRiderId');
    for (const setter of ['setPayout', 'setHistory', 'setNotificationPrefs', 'setUnreadFromServer']) {
      expect(body).toContain('if (isCurrent()) ' + setter);
    }
    expect(body).toContain('const a = await client.getRiderAvailability();\n      if (!isCurrent()) return;');
  });

  it('invalidates the reload on sign-out and suppresses stale or overlapping poll results', () => {
    expect(source).toContain("tokenRef.current = '';\n    reloadRequestId.current += 1;");
    const start = source.indexOf('// Reconciliation poll alongside the realtime channel.');
    const end = source.indexOf('// Availability heartbeat:', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toContain('if (stopped || pending || tokenRef.current !== token) return;');
    expect(body).toContain('if (!stopped && tokenRef.current === token)');
    expect(body).toContain('stopped = true;\n      clearInterval(timer);');
    expect(body).toContain('finally {\n        pending = false;');
    expect(body).toContain('}, [authed, availability.online, client, token]);');
  });
});
