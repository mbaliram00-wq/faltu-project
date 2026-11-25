import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const cart = readFileSync(join(here, 'CartPage.tsx'), 'utf8');
const stepper = readFileSync(join(here, 'ui/Stepper.tsx'), 'utf8');

describe('buyer-web cart stock checkout action', () => {
  it('waits for successful server stock trimming before starting checkout', () => {
    const start = cart.indexOf('const handleProceedToCheckout = async () => {');
    const end = cart.indexOf('\n  };', start) + 5;
    const handler = cart.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(handler).toContain('if (hasStockIssue)');
    expect(handler).toContain('const trimmed = await runStockTrim();');
    expect(handler).toContain('if (!trimmed) return;');
    expect(handler.indexOf('startCheckout?.()')).toBeGreaterThan(handler.indexOf('if (hasStockIssue)'));
  });

  it('does not continue when the server trim request fails', () => {
    const start = cart.indexOf('const runStockTrim = async (): Promise<boolean> => {');
    const end = cart.indexOf('\n  };', start) + 5;
    const handler = cart.slice(start, end);

    expect(handler).toContain('await trimStockFn();');
    expect(handler).toContain('catch {');
    expect(handler).toContain('return false;');
    expect(handler).toContain("toast(t('cart.stockUpdateError'), 'error');");
  });

  it('locks quantity, remove, clear and trim/checkout controls during the update', () => {
    expect(cart).toContain('disabled={stockTrimBusy}');
    expect(cart).toContain('disabled={stockTrimBusy} onClick={() => void clearCartFn?.()}');
    expect(cart).toContain('disabled={stockTrimBusy} onClick={() => void runStockTrim()}');
    expect(cart).toContain('disabled={stockTrimBusy} onClick={() => void handleProceedToCheckout()}');
    expect(stepper).toContain('disabled?: boolean;');
    expect(stepper).toContain('disabled={disabled || value <= min}');
    expect(stepper).toContain('disabled={disabled || !canInc || value >= max}');
  });
});
