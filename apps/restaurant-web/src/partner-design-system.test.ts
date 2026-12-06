import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

describe('restaurant partner console design system', () => {
  it('uses shared Faltu accent tokens instead of a competitor palette', () => {
    expect(css).toContain('--color-primary: var(--color-accent)');
    expect(css).toContain('--color-on-primary: var(--color-text-on-accent-primary)');
    expect(css).not.toContain('#e8541f');
  });

  it('keeps a wide desktop work area with a persistent section rail', () => {
    expect(css).toContain('width: min(calc(100% - 2rem), 94rem)');
    expect(css).toContain('max-width: 94rem;');
    expect(css).not.toContain('max-width: 58rem');
    expect(css).toContain('grid-template-columns: minmax(12rem, 14rem) minmax(0, 1fr)');
    expect(css).toContain('.side-nav {');
    expect(css).toContain('position: sticky;');
  });

  it('highlights the active section and links only to real rendered anchors', () => {
    expect(css).toContain('.side-nav a[aria-current="location"]');
    for (const target of ['board', 'intake-section', 'menu-section', 'owner-hub', 'feedback-section', 'support-section', 'finance-section', 'grow-section', 'outlets-section', 'notifications-section']) {
      expect(main).toContain(`id="${target}"`);
    }
  });

  it('switches the section rail to horizontal scrolling on small screens', () => {
    expect(css).toContain('@media (max-width: 48rem)');
    expect(css).toContain('overflow-x: auto;');
    expect(css).toContain('min-height: 44px;');
  });

  it('styles the threaded support inbox and retry state', () => {
    expect(css).toContain('.support-case-list');
    expect(css).toContain('.support-messages');
    expect(main).toContain('replyStoreSupportCase');
    expect(main).toContain('patchStoreSupportCase');
    expect(main).toContain('createStoreSupportCase');
    expect(main).toContain('supportCasesLoadError');
    expect(main).toContain('support-retry');
    expect(main).toContain('supportCasesScopeKey');
    expect(main).toContain('requestedSupportScope');
  });

  it('routes support requests through shared topics and provides searchable case history', () => {
    expect(main).toContain('PARTNER_SUPPORT_TOPICS');
    expect(main).toContain('formatPartnerSupportSubject');
    expect(main).toContain('formatPartnerSupportMessage');
    expect(main).toContain('data-support-topic');
    expect(main).toContain('data-support-filter');
    expect(main).toContain('support-case-search');
    expect(main).toContain('slice(-5)');
    expect(css).toContain('.support-topic-grid');
    expect(css).toContain('.support-filter-row');
  });

  it('renders partner-only finance and distinguishes a failed statement read', () => {
    expect(main).toContain("if (String(me?.role ?? '') !== 'partner') return '';");
    expect(main).toContain('settlementsLoadError');
    expect(main).toContain('finance-retry');
    expect(main).toContain('Do not treat this as a zero balance.');
  });

  it('keeps the kitchen board heading and lanes outside a keyboard-scrollable table region', () => {
    expect(main).toContain('id="board" aria-labelledby="board-heading"');
    expect(main).toContain('class="board-table-scroll" role="region" aria-label="Kitchen order table" tabindex="0"');
    expect(css).toContain('#board .board-table-scroll:focus-visible');
    expect(css).toContain('min-height: 48px;');
  });

  it('does not present an unavailable order board as an empty lane', () => {
    expect(main).toContain('Order availability could not be confirmed. Retry sync.');
    expect(main).toContain('Order board not loaded. Sign in or refresh.');
    expect(main).toContain('No orders in this lane.');
  });

  it('preserves reduced-motion and visible-focus accessibility rules', () => {
    expect(css).toContain(':focus-visible');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
