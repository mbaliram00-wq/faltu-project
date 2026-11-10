import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const web = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

describe('restaurant web menu recovery', () => {
  it('keys the menu snapshot by user, role and outlet and clears it on scope change', () => {
    expect(web).toContain("let menuProductsScopeKey = '';");
    expect(web).toContain('const menuScopeKey = `${String(me?.sub ?? \'\')}|${String(me?.role ?? \'\')}|${sid}`;');
    expect(web).toContain('if (menuProductsScopeKey !== menuScopeKey)');
    expect(web).toContain('menuProducts = [];');
    expect(web).toContain('menuAddons.clear();');
  });

  it('preserves a same-scope catalog on transient failure but clears it on authorization denial', () => {
    const start = web.indexOf('// Menu read: partner/manager/admin only');
    const end = web.indexOf('// P2 feedback:', start);
    const block = web.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(block).toContain('menuLoadError = friendlyError(e);');
    expect(block).toContain('e instanceof ApiError && (e.status === 401 || e.status === 403)');
    expect(block).not.toContain('return [];');
  });

  it('shows stale menu data as read-only with an explicit retry action', () => {
    expect(web).toContain('function menuReadOnlyRows(rows: StoreProduct[]): string');
    expect(web).toContain('Showing the last confirmed menu as read-only.');
    expect(web).toContain('id="retry-menu"');
    expect(web).toContain("bindEvent(document.querySelector('#retry-menu'), 'click'");
    expect(web).toContain('function reloadMenu(): Promise<void>');
    const start = web.indexOf('async function reloadMenu(): Promise<void>');
    const end = web.indexOf('/** Price in drafts', start);
    const reload = web.slice(start, end);
    expect(reload).toContain('menuLoadError = friendlyError(e);');
    expect(reload).toContain('throw e;');
  });

  it('always releases menu mutation loading state after add, edit, variant or category failure', () => {
    for (const [startMarker, endMarker] of [
      ['async function saveDish(', '/** Create an add-on'],
      ['async function addAddon(', 'function menuReadOnlyRows'],
      ['async function addVariant(', '/** Flip a category'],
      ['async function toggleCategoryListed(', '/** UPSERT'],
      ['async function saveCategoryTimings(', '/** PATCH a dish'],
    ]) {
      const start = web.indexOf(startMarker);
      const end = web.indexOf(endMarker, start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      expect(web.slice(start, end)).toContain('finally {');
      expect(web.slice(start, end)).toContain('loading = false;');
    }
  });
});
