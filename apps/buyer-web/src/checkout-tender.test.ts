// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Batch 1 regression — docs/audit/PHASE1_APPLICATION_FINDINGS.md F1.
 *
 * Defect: `checkoutQuoteOptions()` hardcoded `paymentMethod: 'PREPAID'`, so the
 * COD/UPI/Wallet/Card radio was cosmetic. The selection must be the tender that
 * reaches the backend, and unsupported rails (web has no PSP seam) must fail
 * closed instead of silently funneling to PREPAID.
 */

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('buyer-web checkout tender selection', () => {
  it('maps COD selection to the COD tender', async () => {
    const { resolveCheckoutTender } = await import('./main');
    expect(resolveCheckoutTender('cod')).toBe('COD');
  });

  it('maps prepaid selection to the PREPAID tender', async () => {
    const { resolveCheckoutTender } = await import('./main');
    expect(resolveCheckoutTender('prepaid')).toBe('PREPAID');
  });

  it('default selection (declared "cod") resolves to a valid tender', async () => {
    const { resolveCheckoutTender } = await import('./main');
    expect(resolveCheckoutTender('cod')).toBe('COD');
  });

  it('unsupported rails cannot be submitted (fail closed)', async () => {
    const { resolveCheckoutTender } = await import('./main');
    for (const unsupported of ['upi', 'wallet', 'card', 'PREPAID', 'COD', '', '  ', 'cod ']) {
      expect(() => resolveCheckoutTender(unsupported)).toThrow();
    }
  });

  it('changing selection can only move between supported tenders', async () => {
    const { resolveCheckoutTender } = await import('./main');
    expect(resolveCheckoutTender('cod')).not.toBe(resolveCheckoutTender('prepaid'));
  });
});
