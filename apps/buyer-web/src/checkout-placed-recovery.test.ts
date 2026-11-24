import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
function readProjectFile(relativePath: string): string {
  for (const candidate of [relativePath, `apps/buyer-web/${relativePath}`]) {
    try { return readFileSync(candidate, 'utf8'); } catch {}
  }
  return '';
}

// Source-contract check for the large vanilla checkout handler. The API
// client's behavior and untrusted-error rejection are tested separately.
const source = readProjectFile('src/main.ts');
const start = source.indexOf('const existingOrderId = createdOrderId ?? (checkoutSubmitted ? getAlreadyPlacedCheckoutOrderId(e) : null);');
const end = source.indexOf("} else if (checkoutSubmitted && (code === 'CHECKOUT_QUOTE_CHANGED'", start);
const recovery = start >= 0 && end > start ? source.slice(start, end) : '';

describe('buyer-web committed checkout recovery', () => {
  it('keeps the existing order instead of starting a fresh payment checkout', () => {
    expect(source).toContain('createdOrderId = order.id;');
    expect(recovery).toContain('if (existingOrderId)');
    expect(recovery).toContain("setSharedState({ paymentStatus: 'idle' })");
    expect(recovery).toContain('client().getOrder(existingOrderId)');
    expect(recovery).toContain("navigate('/orders/' + encodeURIComponent(existingOrderId))");
    expect(recovery).not.toContain('createPaymentCheckout(');
    expect(recovery).not.toContain('confirmPayment(');
  });

  it('checks domain detail codes rather than the generic HTTP CONFLICT code first', () => {
    expect(recovery).toContain("error.details?.code ?? error.code ?? ''");
  });
});
