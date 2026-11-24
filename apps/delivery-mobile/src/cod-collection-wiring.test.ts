/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('pay-on-delivery collection wiring', () => {
  const source = readFileSync(new URL('./useRiderData.ts', import.meta.url), 'utf8');
  const collect = source.slice(source.indexOf('const collectCod = useCallback('), source.indexOf('const failCod = useCallback('));
  it('persists an explicit cash or UPI tender before posting and reuses the exact saved key', () => {
    expect(collect).toContain('await saveCodAttempt(orderId, attempt)');
    expect(collect.indexOf('await saveCodAttempt')).toBeLessThan(collect.indexOf('sessionClient.collectOrderCod'));
    expect(collect).toContain('idempotencyKey: attempt.idempotencyKey');
    expect(collect).toContain('method: attempt.method');
    expect(collect).toContain('getOrderCodCollectionAttempt(orderId, attempt.idempotencyKey)');
    expect(collect).toContain('receipt.amountPaisa !== attempt.amountPaisa || receipt.method !== attempt.method');
    expect(collect).not.toContain('codRetryOutcome');
    expect(collect).toContain('if (pending && method)');
  });
  it('requires explicit confirmation and does not claim gateway verification', () => {
    const screen = readFileSync(new URL('./screens.tsx', import.meta.url), 'utf8');
    expect(screen).toContain("i18n('cod.upiUnavailable')");
    expect(screen).toContain('data.collectCod(receipt.orderId, receipt.amount, receipt.method)');
    expect(screen).toContain("label={i18n('cod.upiTender')} tone=\"neutral\" disabled");
    expect(collect).toContain("if (attempt.method === 'UPI')");
    expect(screen).toContain("i18n('cod.recoverAttempt')");
  });
});
