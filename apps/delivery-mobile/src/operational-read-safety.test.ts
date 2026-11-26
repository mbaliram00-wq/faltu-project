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
    expect(source).toContain("tokenRef.current = '';\n    reloadRequestId.current += 1;\n    resetSupportScope();");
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
  it('clears private support cases on session change and fences all support responses', () => {
    expect(source).toContain('supportEpoch.current += 1;');
    expect(source).toContain('setSupportCases([]);');
    expect(source).toContain('if (tokenRef.current !== next) resetSupportScope();');
    const start = source.indexOf('const refreshSupportCases =');
    const end = source.indexOf('const startMaskedContact =', start);
    const body = source.slice(start, end);
    expect(body).toContain('if (!session) return;');
    expect(body).toContain('supportReadId.current === request');
    expect(body).toContain('if (current()) setSupportCases(cases);');
    expect(body.match(/if \(!session \|\| supportWritePending\.current\) return false;/g)).toHaveLength(2);
    expect(body.match(/if \(!current\(\)\) return false;/g)).toHaveLength(2);
    expect(body.match(/if \(current\(\)\) \{\s*supportWritePending\.current = false;/g)).toHaveLength(2);
  });
});
