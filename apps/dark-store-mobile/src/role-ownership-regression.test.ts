import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('dark-store console role boundary', () => {
  it('does not expose picker or packer transitions or direct picklist writes', () => {
    expect(app).not.toContain('setPickItemPickedQty(');
    expect(app).not.toContain("advance(String(o.id), 'PICKING')");
    expect(app).not.toContain("advance(String(o.id), 'PACKING')");
    expect(app).not.toContain("advance(String(o.id), 'PACKED')");
    expect(app).toContain('Waiting for picker');
    expect(app).toContain('Picking in progress');
    expect(app).toContain('Packing in progress');
    expect(app).toContain('dedicated Picker/Packer app');
  });

  it('retains the order-acceptance path for operations roles', () => {
    expect(app).toContain("st === 'PAYMENT_CONFIRMED' && opsMutations");
    expect(app).toContain('onPress: () => void accept(String(o.id))');
  });
});

describe('dark-store mobile async request identity', () => {
  it('prevents stale product and catalog searches from replacing newer results', () => {
    expect(app).toContain('productSearchRequestId.current === requestId');
    expect(app).toContain('catalogSearchRequestId.current === requestId');
    expect(app).toContain('clearTimeout(handle)');
  });

  it('fences picklist results by selected order and exposes a retryable error state', () => {
    expect(app).toContain('const orderId = selected ? String(selected.id) :');
    expect(app).toContain('picklistRequestId.current === requestId');
    expect(app).toContain('setPicklistError(friendlyError(e))');
    expect(app).toContain('setPicklistRetry((value) => value + 1)');
    expect(app).toContain('Picker progress unavailable');
  });
});
