/**
 * Consumer-contract test — the public surface a future React/Vue/Expo
 * shell will import from `@faltu/buyer-app`. Asserts the contracts a
 * component depends on (statusText, a11y attrs, palette, theme switching,
 * tabs, dialog, form fields, focus ring).
 *
 * NOTE: this is a Node-side test. A real browser test (per
 * browser-testing-with-devtools) will land when the consumer shell
 * ships. The assertions here are the spec the browser test will
 * re-verify in a real runtime.
 */
import { describe, it, expect } from 'vitest';
import {
  // tokens + theme
  COLOR, SPACING, RADIUS, TYPE, ELEVATION, theme,
  // a11y
  liveRegion, fieldLabel, buttonAttrs, focusRing,
  // contrast + palette
  contrastRatio, passesAA, PALETTE_AA_PAIRS, tokenForSeverity, textOnSurface,
  // primitives
  tabs, dialog, breadcrumb, toast, textField, selectField, isFieldValid,
  // screen state
  loading, ready, empty, error, isReady, isError,
  // view-models
  trackingTimeline, emptyState, appErrorView, authGate, notifPrefs,
  applyCoupon, maskCard, paymentMethods, storePicker, loadingSkeleton,
  validateHeadings, pageMeta,
} from './index.js';

describe('consumer contract: a11y baseline', () => {
  it('liveRegion produces role=status + aria-atomic=true (the universal pattern)', () => {
    const r = liveRegion('Item added');
    expect(r.attrs.role).toBe('status');
    expect(r.attrs['aria-atomic']).toBe('true');
    expect(r.attrs['aria-live']).toBe('polite');
  });

  it('focusRing returns a visible 2px outline (WCAG 2.4.7)', () => {
    const r = focusRing();
    expect(r.style.outline).toMatch(/^2px solid /);
  });

  it('fieldLabel pairs id + htmlFor', () => {
    const f = fieldLabel('email', { required: true });
    expect(f.id).toBe('email');
    expect(f.htmlFor).toBe('email');
    expect(f.required).toBe(true);
  });

  it('buttonAttrs defaults to type=button', () => {
    const b = buttonAttrs('Continue');
    expect(b.type).toBe('button');
  });
});

describe('consumer contract: palette + contrast', () => {
  it('every PALETTE_AA_PAIRS entry actually passes AA (self-check at import time)', () => {
    expect(PALETTE_AA_PAIRS.length).toBeGreaterThan(0);
    for (const p of PALETTE_AA_PAIRS) {
      expect(passesAA(p.fg, p.bg, p.largeOnly ?? false)).toBe(true);
    }
  });

  it('textOnSurface returns a passing-AA pair for surface and brandSubtle', () => {
    expect(passesAA(textOnSurface('surface'), COLOR.surface)).toBe(true);
    expect(passesAA(textOnSurface('brandSubtle'), COLOR.brandSubtle)).toBe(true);
  });

  it('tokenForSeverity covers all 4 severities', () => {
    for (const s of ['success', 'info', 'warning', 'error'] as const) {
      const p = tokenForSeverity(s);
      expect(p.fg).toBeTruthy();
      expect(p.bg).toBeTruthy();
      expect(p.border).toBeTruthy();
    }
  });
});

describe('consumer contract: theme switching', () => {
  it('light and dark themes share the type scale but differ in color', () => {
    const l = theme('light');
    const d = theme('dark');
    expect(l.type.size.base).toBe(d.type.size.base);
    expect(l.color.brand).not.toBe(d.color.brand);
  });

  it('both themes keep ELEVATION shape (4 entries: none, sm, md, lg)', () => {
    expect(Object.keys(theme('light').elevation).sort()).toEqual(['lg', 'md', 'none', 'sm']);
    expect(Object.keys(theme('dark').elevation).sort()).toEqual(['lg', 'md', 'none', 'sm']);
  });
});

describe('consumer contract: tabs + dialog + breadcrumb', () => {
  it('tabs returns role=tablist with at least one active tab', () => {
    const v = tabs([{ id: 'a', label: 'A', disabled: false }, { id: 'b', label: 'B', disabled: false }], 'a');
    expect(v.list.role).toBe('tablist');
    const selected = v.list.items.filter((t) => t['aria-selected']);
    expect(selected.length).toBe(1);
  });

  it('dialog returns modal=true with titleId + bodyId', () => {
    const d = dialog({
      id: 'x',
      title: 't',
      body: 'b',
      actions: [{ label: 'OK', kind: 'primary' }],
    });
    expect(d.modal).toBe(true);
    expect(d.titleId).toBeTruthy();
    expect(d.bodyId).toBeTruthy();
  });

  it('breadcrumb auto-marks the last item as current (screenId=null)', () => {
    const b = breadcrumb([{ label: 'Home', screenId: 'Home' }, { label: 'Cart', screenId: 'Cart' }]);
    expect(b.items[1]!.screenId).toBeNull();
  });
});

describe('consumer contract: forms + toasts', () => {
  it('textField rejects empty labels and isFieldValid flags empty required fields', () => {
    expect(() => textField('x', '', '')).toThrow();
    const f = textField('email', 'Email', '', { required: true });
    expect(isFieldValid(f)).toBe(false);
  });

  it('selectField requires at least one option', () => {
    expect(() => selectField('p', 'P', '', [])).toThrow();
  });

  it('toast assigns unique ids and uses assertive copy for errors', () => {
    const a = toast('success', 'x');
    const b = toast('error', 'y');
    expect(a.id).not.toBe(b.id);
    expect(b.statusText).toMatch(/^Error/);
  });
});

describe('consumer contract: screen states', () => {
  it('ready/loading/empty/error are mutually exclusive and discriminated', () => {
    const r = ready('Cart', { items: 0 });
    const l = loading('Cart');
    const e = empty('Cart', 'cart');
    const er = error('Cart', 'X', 'y');
    expect(isReady(r)).toBe(true);
    expect(isReady(l)).toBe(false);
    expect(isReady(e)).toBe(false);
    expect(isReady(er)).toBe(false);
    expect(isError(er)).toBe(true);
  });
});

describe('consumer contract: view-models return statusText', () => {
  it('every shipped view-model has a statusText for the live region', () => {
    expect(loadingSkeleton('Cart').statusText.length).toBeGreaterThan(0);
    expect(trackingTimeline('PICKING', '8 min').statusText.length).toBeGreaterThan(0);
    expect(emptyState('orders').statusText.length).toBeGreaterThan(0);
    expect(appErrorView({ code: 'NETWORK_OFFLINE' }).statusText.length).toBeGreaterThan(0);
    expect(authGate(() => null).statusText.length).toBeGreaterThan(0);
    expect(notifPrefs({ order_updates: true, streak: false, challenges: false, marketing: false }).statusText.length).toBeGreaterThan(0);
    expect(applyCoupon({ code: 'WELCOME100', orderTotalPaisa: 200 }).statusText.length).toBeGreaterThan(0);
    expect(maskCard('4242424242424242').length).toBeGreaterThan(0);
    expect(paymentMethods([{ id: 'm', kind: 'card', display: '**** 1234', lastUsedAt: null, isDefault: true }]).statusText.length).toBeGreaterThan(0);
    expect(storePicker([{ id: 's', name: 'A', isOpen: true, distanceKm: 1, etaMin: 5 }]).statusText.length).toBeGreaterThan(0);
  });
});

describe('consumer contract: heading + page meta', () => {
  it('validateHeadings flags missing h1 and skips', () => {
    const r = validateHeadings([{ level: 2, text: 'S' }]);
    expect(r.ok).toBe(false);
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('pageMeta returns title under 60 chars (SEO limit)', () => {
    const m = pageMeta('Home');
    expect(m.title.length).toBeLessThanOrEqual(60);
  });
});

describe('consumer contract: design tokens exposed', () => {
  it('exports COLOR, SPACING, RADIUS, TYPE, ELEVATION', () => {
    expect(COLOR.brand).toBeTruthy();
    expect(SPACING.base).toBe(16);
    expect(RADIUS.pill).toBe(999);
    expect(TYPE.size.base).toBe(16);
    expect(ELEVATION.none).toBe('none');
  });

  it('contrastRatio is symmetric and bounded [1, 21]', () => {
    const a = contrastRatio('#000000', '#FFFFFF');
    const b = contrastRatio('#FFFFFF', '#000000');
    expect(a).toBeCloseTo(b, 5);
    expect(a).toBeLessThanOrEqual(21);
    expect(a).toBeGreaterThanOrEqual(1);
  });
});
