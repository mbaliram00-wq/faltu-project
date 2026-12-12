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
    for (const setter of ['setPayout', 'setHistory', 'setUnreadFromServer']) {
      expect(body).toContain('if (isCurrent()) ' + setter);
    }
    expect(body).toContain('const a = await client.getRiderAvailability();\n        if (!isCurrent()) return;');
    expect(body).toContain('availabilityVersion.current === availabilityRequest');
    expect(body).toContain('profileRequest !== null && profileReadId.current === profileRequest');
    expect(body).toContain('isCurrent() && preferenceReadId.current === preferenceRequest');
    expect(body).toContain('if (preferenceCurrent()) setNotificationPrefs(result);');
    expect(body).toContain("settingsWritePending.current !== 'notifications'");
  });

  it('invalidates the reload on sign-out and suppresses stale or overlapping poll results', () => {
    expect(source).toContain("tokenRef.current = '';\n    reloadRequestId.current += 1;\n    resetSupportScope();");
    const start = source.indexOf('// Reconciliation poll alongside the realtime channel.');
    const end = source.indexOf('// Availability heartbeat:', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toContain('if (stopped || pending || tokenRef.current !== token) return;');
    expect(body).toContain('await readOffers(token, () => !stopped)');
    expect(body).toContain('stopped = true;\n      clearInterval(timer);');
    expect(body).toContain('finally {\n        pending = false;');
    expect(body).toContain('}, [authed, availability.online, readOffers, token]);');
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
  it('isolates settings callbacks and invalidates competing reads on writes', () => {
    expect(source).toContain('settingsEpoch.current += 1;');
    expect(source).toContain('if (tokenRef.current !== next) resetSettingsScope();');
    expect(source).toContain('resetSupportScope();\n    resetSettingsScope();');
    const body = source.slice(source.indexOf('const updateNotificationPrefs ='), source.indexOf('const myOrderIds ='));
    expect(body.match(/if \(!session \|\| settingsWritePending\.current\) return false;/g)).toHaveLength(2);
    expect(body).toContain('preferenceReadId.current += 1;');
    expect(body).toContain('profileReadId.current += 1;');
    expect(body).toContain('profileReadId.current === request');
    expect(body.match(/if \(!current\(\)\) return false;/g)).toHaveLength(2);
    expect(body.match(/if \(current\(\)\) \{\s*settingsWritePending\.current = null;/g)).toHaveLength(2);
  });
  it('fences availability responses and coalesces manual and heartbeat requests', () => {
    expect(source).toContain('if (tokenRef.current !== next) resetAvailabilityScope();');
    expect(source).toContain('resetSettingsScope();\n    resetAvailabilityScope();');
    const toggle = source.slice(source.indexOf('const toggleAvailability ='), source.indexOf('const actOnOffer ='));
    expect(toggle).toContain('if (!session || availabilityTogglePending.current) return;');
    expect(toggle).toContain('tokenRef.current === session && availabilityEpoch.current === epoch');
    expect(toggle).toContain('const sessionClient = createClient(() => session);');
    expect(toggle).toContain('availabilityVersion.current += 1;');
    expect(toggle).toContain('await checkLocationReadiness();\n          if (!current()) return;');
    expect(toggle).toContain("await sessionClient.setRiderAvailability(true, { intent: 'explicit' });\n          if (!current()) return;");
    expect(toggle).toContain('await sessionClient.setRiderAvailability(false);\n        if (!current()) return;');
    const heartbeat = source.slice(source.indexOf('// Availability heartbeat:'), source.indexOf('// Dispatch can only see'));
    expect(heartbeat).toContain('availabilityTogglePending.current || availabilityHeartbeatPending.current');
    expect(heartbeat).toContain('availabilityVersion.current === version');
    expect(heartbeat).toContain('if (availabilityEpoch.current === epoch) availabilityHeartbeatPending.current = false;');
  });
});

describe('shared offer read ownership', () => {
  it('retains rows on failure and replaces the bounded page only on the latest read', () => {
    const body = source.slice(source.indexOf('const readOffers ='), source.indexOf('const reloadRequestId ='));
    expect(body).toContain('offerReadId.current === request');
    expect(body).toContain("setOffers(rows)");
    expect(body).toContain("publishOfferReadState('unavailable')");
    expect(source).not.toContain('setOffers(offs)');
    expect(source).not.toContain('mergeOffers(prev, next)');
  });
  it('invalidates reads during offer mutations and never retries a write automatically', () => {
    const body = source.slice(source.indexOf('const actOnOffer ='), source.indexOf('const transition ='));
    expect(body).toContain('offerReadId.current += 1');
    expect(body).toContain("offersReadStateRef.current !== 'confirmed'");
    expect(body).toContain('offerAction.current === flight');
    expect(body).toContain('await readOffers(session)');
    expect(body.match(/sessionClient\.acceptDispatchOffer\(/g)).toHaveLength(1);
    expect(body.match(/sessionClient\.declineDispatchOffer\(/g)).toHaveLength(1);
  });
});
