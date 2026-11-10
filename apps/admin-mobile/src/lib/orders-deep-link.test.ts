import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '../screens/OrdersScreen.tsx'), 'utf8');

describe('admin order incident deep links', () => {
  it('uses the fetched order for timeline retry instead of the queue-only selection', () => {
    expect(source).toContain('onReloadEvents={() => void loadEvents(String(selectedOrder.id))}');
    expect(source).not.toContain('onReloadEvents={() => void loadEvents(String(selected.id))}');
  });

  it('dismisses an incident deep link when the operator returns to the orders queue', () => {
    expect(source).toContain('const [dismissedInitialOrderId, setDismissedInitialOrderId]');
    expect(source).toContain('initialOrderId && dismissedInitialOrderId !== initialOrderId');
    expect(source).toContain('setDismissedInitialOrderId(initialOrderId ?? null)');
    expect(source).toContain('if (activeInitialOrderId && lookupLoading)');
    expect(source).toContain('if (activeInitialOrderId && !lookupLoading && !lookupOrder && !selected)');
  });

  it('retries the same authoritative lookup through the request effect', () => {
    expect(source).toContain('const [lookupRetryCount, setLookupRetryCount]');
    expect(source).toContain('actions.openOrder(activeInitialOrderId)');
    expect(source).toContain('actions.openOrder, lookupRetryCount');
    expect(source).toContain('setLookupRetryCount((count) => count + 1)');
  });
  it('loads the fetched order timeline and ignores stale responses from previous selections', () => {
    expect(source).toContain('const activeOrderId = selectedOrder ? String(selectedOrder.id) : null;');
    expect(source).toContain('void loadEvents(activeOrderId)');
    expect(source).toContain('const requestId = ++eventsRequestId.current');
    expect(source).toContain('if (requestId === eventsRequestId.current) setEvents(nextEvents)');
    expect(source).toContain('eventsRequestId.current += 1');
    expect(source).toContain('onReloadEvents={() => void loadEvents(String(selectedOrder.id))}');
  });

});
