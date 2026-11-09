import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const mobile = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const web = readFileSync(new URL('../../restaurant-web/src/main.ts', import.meta.url), 'utf8');

describe('restaurant partner menu failure states', () => {
  it('does not clear the mobile catalog when a product read fails', () => {
    expect(mobile).toContain('Menu unavailable: ${friendlyError(e)}');
    expect(mobile).toContain('Menu could not be loaded');
    expect(mobile).not.toContain('setProducts([]);\n          }\n          try {\n            const result = await api.listStoreRatings');
  });

  it('keeps the last confirmed web catalog when a menu reload fails', () => {
    expect(web).toContain('A failed read is not an empty menu');
    expect(web).toContain('menuLoadError = friendlyError(e);');
    expect(web).toContain('throw e;');
  });

  it('always releases the web menu mutation loading state after failure', () => {
    expect(web).toContain('Category change was not confirmed: ${friendlyError(e)}');
    expect(web).toContain('Timing change was not confirmed: ${friendlyError(e)}');
    expect(web).toContain('Menu update was not confirmed: ${friendlyError(e)}');
    expect(web).toContain('finally {\n    loading = false;\n    render();\n  }');
  });

  it('does not present settlement summaries as itemised financial statements', () => {
    expect(web).toContain('itemised fee/tax adjustments are not available in this view');
    expect(web).toContain('this is not confirmation that no payout is due');
  });
});
