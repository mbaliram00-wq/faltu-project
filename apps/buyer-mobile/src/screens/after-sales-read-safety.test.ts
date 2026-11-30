// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const returns = read('./ReturnsScreen.tsx');
const detail = read('./OrderDetailScreen.tsx');
const help = read('./HelpScreen.tsx');
const orders = read('./OrdersScreen.tsx');

describe('after-sales read safety', () => {
  it('requires a verified nonempty item snapshot before a return can be submitted', () => {
    expect(returns).toContain('const linesReady = loadedOrderId === orderId && lines.length > 0');
    expect(returns).toContain('if (!linesReady || picked.size === 0)');
    expect(returns).toContain('if (ids.length !== picked.size || ids.length === 0)');
    expect(returns).toContain('disabled={submitting || !linesReady || picked.size === 0}');
  });

  it('does not invent an arrival estimate or reuse an abandoned order response', () => {
    expect(detail).not.toContain("'~30 min'");
    expect(detail).toContain("t('tracking.etaNotAvailable')");
    expect(detail).toContain('<OrderDetailContent key={orderId}');
    expect(detail).toContain('if (requestId !== readRequestId.current) return;');
  });

  it('keeps order-list tracking on the dedicated screen without a fabricated ETA', () => {
    expect(orders).not.toContain("'~30 min'");
    expect(orders).not.toContain('api.track(orderId)');
    expect(orders).toContain("navigate('orderTracking', { orderId: id })");
  });

  it('displays payment and case data only for the selected identity', () => {
    expect(help).toContain('paymentResult?.orderId === selectedOrderId');
    expect(help).toContain('String(p.orderId) === requestedOrderId');
    expect(help).toContain('caseResult?.caseId === activeCaseId');
    expect(help).toContain('String(caseRow.id) !== activeCaseId');
  });
});

describe('support session ownership', () => {
  it('isolates help data and suppresses unauthenticated support reads', () => {
    expect(help).toContain('<HelpContent key={session.revision}');
    expect(help).toContain('session.token !== token');
    expect(help).toContain('if (!activeSession.current || !signedIn) return;');
    expect(help).toContain('activeSession.current = false');
  });
  it('does not publish late support mutation responses', () => {
    expect(help).toContain('if (!activeSession.current) return;\n      setComposerOpen(false);');
    expect(help).toContain('await api.raw.replySupportCase(activeCaseId, { body });\n      if (!activeSession.current) return;');
    expect(help).toContain('await loadSupportCases();\n      if (!activeSession.current) return;');
  });
});
