import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const web = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

describe('restaurant web menu scope and failure recovery', () => {
  it('keys menu snapshots by user, role and outlet and fences late responses', () => {
    expect(web).toContain("let menuProductsScopeKey = '';");
    expect(web).toContain("const menuScopeKey = `${String(me?.sub ?? '')}|${String(me?.role ?? '')}|${sid}`;");
    expect(web).toContain('if (menuProductsScopeKey !== menuScopeKey)');
    expect(web).toContain('const requestId = ++menuRequestId;');
    expect(web).toContain('requestId !== menuRequestId');
    expect(web).toContain('menuAddons.clear();');
  });

  it('preserves same-scope menu on transient error and clears on authorization denial', () => {
    const start = web.indexOf('// Menu cache ownership is user + role + outlet.');
    const end = web.indexOf('// P2 feedback:', start);
    const block = web.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(block).toContain('menuLoadError = friendlyError(e);');
    expect(block).toContain('e instanceof ApiError && (e.status === 401 || e.status === 403)');
    expect(block).not.toContain('return [];');
    expect(block).toContain('menuProducts = [];');
  });

  it('renders failed menu reads as read-only stale data with a retry action', () => {
    expect(web).toContain('function menuReadOnlyRows(rows: StoreProduct[]): string');
    expect(web).toContain('Showing the last confirmed menu as read-only.');
    expect(web).toContain('id="retry-menu"');
    expect(web).toContain("bindEvent(document.querySelector('#retry-menu'), 'click'");
    expect(web).toContain('throw e;');
  });

  it('always releases the shared loading lock after menu mutations fail', () => {
    const regions = [
      ['async function addVariant(', '/** Flip a category'],
      ['async function toggleCategoryListed(', '/** UPSERT the category'],
      ['async function saveCategoryTimings(', '/** PATCH a dish'],
      ['async function saveDish(', '/** Create an add-on'],
      ['async function addAddon(', '/** Zomato dish detail'],
    ];
    for (const [startMarker, endMarker] of regions) {
      const start = web.indexOf(startMarker);
      const end = web.indexOf(endMarker, start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      expect(web.slice(start, end)).toContain('finally {');
      expect(web.slice(start, end)).toContain('loading = false;');
    }
  });
});
