import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('dark-store acceptance role parity', () => {
  it('keeps partner, manager and admin acceptance actions available', () => {
    expect(app).toContain(
      "st === 'PAYMENT_CONFIRMED' && opsMutations && (me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin')",
    );
    expect(app).toContain(
      "opsMutations && (me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin') && st === 'PAYMENT_CONFIRMED'",
    );
  });

  it('does not expose picker/packer floor mutations from the ops console', () => {
    expect(app).not.toContain('setPickItemPickedQty(');
    expect(app).not.toContain('const advance =');
    expect(app).not.toContain('api.transitionOrderStatus(id, to)');
    expect(app).toContain('Floor work is completed in the dedicated Picker/Packer app.');
    expect(app).toContain('Waiting for picker');
  });
});

describe('dark-store mobile async read recovery', () => {
  it('fences product and catalog search results by query, store and session identity', () => {
    expect(app).toContain('const productSearchRequestId = useRef(0);');
    expect(app).toContain('const catalogSearchRequestId = useRef(0);');
    expect(app).toContain('productSearchRequestId.current === requestId');
    expect(app).toContain('catalogSearchRequestId.current === requestId');
    expect(app).toContain('[api, storeId, productQuery, say, token]');
    expect(app).toContain('[api, storeId, catalogQuery, say, token]');
    expect(app).toContain('clearTimeout(handle)');
    expect(app).toContain('Do not show results for the previous query/store under the new search input.');
    expect(app).toContain('Do not keep the previous catalog query visible while the new one loads.');
  });

  it('fences picklist progress to the selected PICKING order and provides retry', () => {
    expect(app).toContain('const picklistRequestId = useRef(0);');
    expect(app).toContain("const isPicking = selected && String(selected.status) === 'PICKING';");
    expect(app).toContain('picklistRequestId.current === requestId');
    expect(app).toContain('setPicklistError(friendlyError(e))');
    expect(app).toContain('setPicklistLoading(true)');
    expect(app).toContain('setPicklistRetry((value) => value + 1)');
    expect(app).toContain('Picker progress unavailable');
    expect(app).toContain('Retry progress');
  });
});
