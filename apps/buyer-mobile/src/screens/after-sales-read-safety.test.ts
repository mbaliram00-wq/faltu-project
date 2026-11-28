// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const returns = read('./ReturnsScreen.tsx');
const detail = read('./OrderDetailScreen.tsx');
const help = read('./HelpScreen.tsx');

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

  it('displays payment and case data only for the selected identity', () => {
    expect(help).toContain('paymentResult?.orderId === selectedOrderId');
    expect(help).toContain('String(p.orderId) === requestedOrderId');
    expect(help).toContain('caseResult?.caseId === activeCaseId');
    expect(help).toContain('String(caseRow.id) !== activeCaseId');
  });
});
