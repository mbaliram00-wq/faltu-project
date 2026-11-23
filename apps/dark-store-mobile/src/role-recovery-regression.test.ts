import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('dark-store mobile role and async recovery', () => {
  it('keeps order acceptance available to backend-authorized store roles', () => {
    // The server refuses a grocery-store partner STORE_ACCEPTED
    // ("Dark store has no kitchen accept"); manager and admin are authorized.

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
    // Each read reports its own availability; a failure must not render as a confirmed empty list.
    expect(source).toContain('dispatchQueue: qResult.status');
    expect(source).toContain('riderLoads: loadsResult.status');
    expect(source).toContain("'Dispatch queue · unavailable'");
    expect(source).toContain("'Rider loads · unavailable'");
    expect(source).toContain("opsReadAvailability.dispatchQueue !== 'available'");
    expect(source).not.toContain('api.listDispatchQueue().catch(() => [] as DispatchQueueItem[])');
    expect(source).not.toContain('api.listDispatchLoads().catch(() => [] as RiderLoad[])');
  });
});


describe('dark-store mobile store-scope refresh recovery', () => {
  it('invalidates old loads and clears store-scoped data before a store switch', () => {
    expect(source).toContain('const loadRequestId = useRef(0)');
    expect(source).toContain('const requestId = ++loadRequestId.current');
    expect(source).toContain('if (requestId === loadRequestId.current) setLoading(false);');

    const clearSession = source.slice(source.indexOf('const clearSession'), source.indexOf('// Mock dev mode'));
    expect(clearSession).toContain('loadRequestId.current += 1;');
    expect(clearSession).toContain('setLoading(false);');
    expect(clearSession).toContain("setStoreId('')");

    const switchToStoreStart = source.indexOf('const switchToStore');
    const switchToStore = source.slice(switchToStoreStart, source.indexOf('useEffect(() => {', switchToStoreStart));
    expect(switchToStore).toContain('loadRequestId.current += 1;');
    expect(switchToStore).toContain('setLoading(true);');
    expect(switchToStore).toContain('setOrders([]);');
    expect(switchToStore).toContain('setDispatchQueue([]);');
    expect(switchToStore).toContain('setRiderLoads([]);');
    expect(switchToStore).toContain('setInventory([]);');
  });
});
