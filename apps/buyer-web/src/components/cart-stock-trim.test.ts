import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CartPage } from './CartPage';
import { LocaleProvider } from './ui/LocaleProvider';
import { getState, setState } from '../state/store';

const here = dirname(fileURLToPath(import.meta.url));
const cart = readFileSync(join(here, 'CartPage.tsx'), 'utf8');
const stepper = readFileSync(join(here, 'ui/Stepper.tsx'), 'utf8');

describe('buyer-web cart stock checkout action', () => {
  it('renders a listed dish without a stock cap and limits a grocery pack to the last unit', () => {
    const previous = { ...getState() };
    const item = { productId: 'fixture', quantity: 1 };
    const render = (available: number | null) => {
      setState({
        bootLoading: false,
        cart: { items: [item], storeId: 'store', userId: 'buyer', updatedAt: '2026-12-30T00:00:00Z' },
        cartStock: { storeId: 'store', ok: true, lines: [{ ...item, available, ok: true }] },
      });
      return renderToStaticMarkup(createElement(LocaleProvider, { children: createElement(CartPage) }));
    };
    try {
      const menu = render(null);
      expect(menu).not.toContain('null available');
      expect(menu).toMatch(/<button(?![^>]*disabled)[^>]*aria-label="Increase quantity"/);
      const grocery = render(1);
      expect(grocery).toContain('1 available');
      expect(grocery).toMatch(/<button(?=[^>]*disabled)[^>]*aria-label="Increase quantity"/);
    } finally {
      setState(previous);
    }
  });

  it.each([3, 2])('renders repeated pack quantities 2 and 1 against %i total units', (units) => {
    const previous = { ...getState() };
    const items = [{ productId: 'pack', quantity: 2 }, { productId: 'pack', quantity: 1 }];
    try {
      setState({
        bootLoading: false,
        cart: { items, storeId: 'store', userId: 'buyer', updatedAt: '2026-12-30T00:00:00Z' },
        cartStock: { ok: units >= 3, storeId: 'store', lines: [
          { ...items[0]!, available: units, ok: true },
          { ...items[1]!, available: units - 2, ok: units >= 3 },
        ] },
      });
      const html = renderToStaticMarkup(createElement(LocaleProvider, { children: createElement(CartPage) }));
      expect(html).toContain('2 available');
      expect(html).toContain(units === 3 ? '1 available' : 'Out of stock');
      expect(html.match(/<button(?=[^>]*disabled)[^>]*aria-label="Increase quantity"/g)).toHaveLength(2);
    } finally {
      setState(previous);
    }
  });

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
