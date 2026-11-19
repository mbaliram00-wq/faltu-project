import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('dark-store mobile role and async recovery', () => {
  it('keeps order acceptance available to backend-authorized store roles', () => {
    // The server refuses a grocery-store partner STORE_ACCEPTED
    // ("Dark store has no kitchen accept"); manager and admin are authorized.
    expect(source).toContain("me?.role === 'manager' || me?.role === 'admin'");
    expect(source).not.toContain("me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin'");

  });
  it('fences product and catalog searches against stale responses', () => {
    expect(source).toContain('productSearchRequestId.current === requestId');
    expect(source).toContain('catalogSearchRequestId.current === requestId');
  });
  it('fences picklist responses and exposes loading, error and retry states', () => {
    expect(source).toContain('picklistRequestId.current === requestId');
    expect(source).toContain('Picker progress unavailable');
    expect(source).toContain('Retry progress');
    expect(source).toContain('Loading picker progress');
  });
});


describe('dark-store mobile dispatch read recovery', () => {
  it('does not turn failed dispatch and rider reads into confirmed empty states', () => {
    expect(source).toContain('setDispatchReadError(friendlyError(q.error))');
    expect(source).toContain('setRiderLoadReadError(friendlyError(loads.error))');
    expect(source).toContain('Dispatch queue unavailable');
    expect(source).toContain('Rider availability unavailable');
    expect(source).toContain('disabled={Boolean(dispatchReadError) || dispatchQueue.length === 0}');
    expect(source).not.toContain('api.listDispatchQueue().catch(() => [] as DispatchQueueItem[])');
    expect(source).not.toContain('api.listDispatchLoads().catch(() => [] as RiderLoad[])');
  });
});
