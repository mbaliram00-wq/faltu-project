// @vitest-environment jsdom
/**
 * DOM render test — the closest equivalent to a chrome-devtools MCP browser
 * test we can run without a consumer shell. We mount the public view-model
 * surface from `./index.js` to a real DOM (jsdom) and assert the contracts
 * a browser would check: console clean, ARIA attrs, focus order, heading
 * hierarchy, palette pairs, screen reader text, keyboard nav, and form
 * association.
 *
 * When a React/Vue/Expo consumer lands, the same assertions will run
 * against the real runtime via chrome-devtools MCP.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  // view-models
  tabs, dialog, breadcrumb, toast, textField, selectField, isFieldValid, invalidFields, errorSummary,
  loading, ready, empty, error as screenError,
  liveRegion, fieldLabel, buttonAttrs, focusRing,
  // tokens
  COLOR, SPACING, theme, focusRingColor,
  // contrast
  passesAA, PALETTE_AA_PAIRS,
  // validate
  validateHeadings, pageMeta,
  // loading
  loadingSkeleton,
} from './index.js';

let consoleErrors: string[] = [];
let consoleWarns: string[] = [];

beforeEach(() => {
  consoleErrors = [];
  consoleWarns = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args.map(String).join(' '));
  });
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    consoleWarns.push(args.map(String).join(' '));
  });
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Build a tablist + tabpanels DOM from the tabs() view-model. */
function renderTabs(view: ReturnType<typeof tabs>): HTMLElement {
  const wrap = document.createElement('div');
  const list = document.createElement('div');
  list.setAttribute('role', view.list.role);
  list.setAttribute('aria-orientation', view.list['aria-orientation']);
  for (const t of view.list.items) {
    const btn = document.createElement('button');
    btn.id = t.id;
    btn.setAttribute('role', t.role);
    btn.setAttribute('aria-selected', String(t['aria-selected']));
    btn.setAttribute('aria-controls', t['aria-controls']);
    btn.setAttribute('tabindex', String(t.tabindex));
    if (t['aria-disabled']) btn.setAttribute('aria-disabled', 'true');
    btn.textContent = t.label;
    list.appendChild(btn);
  }
  wrap.appendChild(list);
  for (const p of view.panels) {
    const panel = document.createElement('div');
    panel.id = p.id;
    panel.setAttribute('role', p.role);
    panel.setAttribute('aria-labelledby', p['aria-labelledby']);
    panel.setAttribute('tabindex', String(p.tabindex));
    if (p.hidden) panel.setAttribute('hidden', '');
    panel.textContent = `Panel for ${p['aria-labelledby']}`;
    wrap.appendChild(panel);
  }
  return wrap;
}

function renderLiveRegion(text: string, urgent = false): HTMLElement {
  const r = liveRegion(text, urgent);
  const el = document.createElement('div');
  el.setAttribute('role', r.attrs.role);
  el.setAttribute('aria-live', r.attrs['aria-live']);
  el.setAttribute('aria-atomic', r.attrs['aria-atomic']);
  el.setAttribute('aria-label', r.attrs['aria-label']);
  el.textContent = r.text;
  return el;
}

function renderField(field: ReturnType<typeof textField>): HTMLElement {
  const wrap = document.createElement('div');
  const lbl = fieldLabel(field.id, { required: field.required, invalid: field.invalid, describedById: field.describedById });
  const label = document.createElement('label');
  label.id = lbl.id;
  label.setAttribute('for', lbl.htmlFor);
  label.textContent = field.label;
  wrap.appendChild(label);
  const input = document.createElement(field.kind === 'textarea' ? 'textarea' : field.kind === 'select' ? 'select' : 'input');
  input.id = field.id;
  input.setAttribute('aria-describedby', field.describedById);
  if (field.required) input.setAttribute('required', '');
  if (field.invalid) input.setAttribute('aria-invalid', 'true');
  if (field.placeholder) input.setAttribute('placeholder', field.placeholder);
  if (field.kind === 'select') {
    for (const opt of field.options) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      input.appendChild(o);
    }
  } else {
    (input as HTMLInputElement).value = field.value;
  }
  wrap.appendChild(input);
  if (field.errorText) {
    const err = document.createElement('span');
    err.id = field.describedById;
    err.textContent = field.errorText;
    wrap.appendChild(err);
  }
  return wrap;
}

function renderDialog(d: ReturnType<typeof dialog>): HTMLElement {
  const root = document.createElement('div');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', String(d.modal));
  root.setAttribute('aria-labelledby', d.titleId);
  root.setAttribute('aria-describedby', d.bodyId);
  const h = document.createElement('h2');
  h.id = d.titleId;
  h.textContent = d.title;
  root.appendChild(h);
  const p = document.createElement('p');
  p.id = d.bodyId;
  p.textContent = d.body;
  root.appendChild(p);
  for (const a of d.actions) {
    const b = document.createElement('button');
    b.id = `dlg-${a.kind}`;
    if (d.defaultFocusId === b.id) b.setAttribute('autofocus', '');
    b.textContent = a.label;
    root.appendChild(b);
  }
  return root;
}

function renderFocusRing(): HTMLElement {
  const r = focusRing();
  const btn = document.createElement('button');
  btn.textContent = 'Focus me';
  Object.assign(btn.style, r.style);
  return btn;
}

describe('DOM: console is clean across all renders', () => {
  it('no errors or warnings after rendering tabs, dialog, fields, live region', () => {
    document.body.appendChild(renderTabs(tabs([{ id: 'a', label: 'A', disabled: false }], 'a')));
    document.body.appendChild(renderDialog(dialog({ id: 'd', title: 't', body: 'b', actions: [{ label: 'OK', kind: 'primary' }] })));
    document.body.appendChild(renderField(textField('email', 'Email', 'a@b.com')));
    document.body.appendChild(renderLiveRegion('Item added'));
    expect(consoleErrors).toEqual([]);
    expect(consoleWarns).toEqual([]);
  });
});

describe('DOM: ARIA live region (screen reader announcements)', () => {
  it('live region has role=status + aria-atomic=true + aria-live=polite', () => {
    const el = renderLiveRegion('Item added');
    document.body.appendChild(el);
    expect(el.getAttribute('role')).toBe('status');
    expect(el.getAttribute('aria-atomic')).toBe('true');
    expect(el.getAttribute('aria-live')).toBe('polite');
  });

  it('error live region escalates to aria-live=assertive', () => {
    const el = renderLiveRegion('Payment failed', true);
    document.body.appendChild(el);
    expect(el.getAttribute('aria-live')).toBe('assertive');
  });
});

describe('DOM: tabs keyboard navigation (WCAG tabs pattern)', () => {
  const ITEMS = [
    { id: 'upcoming', label: 'Upcoming', disabled: false },
    { id: 'delivered', label: 'Delivered', disabled: false },
    { id: 'returned', label: 'Returned', disabled: false },
  ];

  it('only the active tab is tabindex=0 (roving tabindex)', () => {
    const view = tabs(ITEMS, 'delivered');
    document.body.appendChild(renderTabs(view));
    const focusable = Array.from(document.querySelectorAll('[role="tab"]'))
      .filter((el) => el.getAttribute('tabindex') === '0');
    expect(focusable.length).toBe(1);
    expect(focusable[0]!.id).toBe('delivered');
  });

  it('aria-selected flips between tabs', () => {
    const v1 = tabs(ITEMS, 'upcoming');
    document.body.innerHTML = '';
    document.body.appendChild(renderTabs(v1));
    expect(document.querySelector('#upcoming')!.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('#delivered')!.getAttribute('aria-selected')).toBe('false');
  });

  it('ArrowRight moves focus to the next tab (roving)', () => {
    const view = tabs(ITEMS, 'upcoming');
    const nextId = view.onKey(ITEMS, 'upcoming', 'ArrowRight');
    expect(nextId).toBe('delivered');
  });

  it('disabled tabs are skipped in arrow navigation', () => {
    const items = [
      { id: 'a', label: 'A', disabled: false },
      { id: 'b', label: 'B', disabled: true },
      { id: 'c', label: 'C', disabled: false },
    ];
    const view = tabs(items, 'a');
    expect(view.onKey(items, 'a', 'ArrowRight')).toBe('c');
  });

  it('only the active panel is visible; others are hidden', () => {
    const view = tabs(ITEMS, 'delivered');
    document.body.appendChild(renderTabs(view));
    const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));
    const visible = panels.filter((p) => !p.hasAttribute('hidden'));
    expect(visible.length).toBe(1);
    expect(visible[0]!.id).toBe('tabpanel-delivered');
  });
});

describe('DOM: form fields have correct label + input association', () => {
  it('textField renders <label for=id> paired with the input', () => {
    const f = textField('email', 'Email', 'a@b.com', { required: true });
    document.body.appendChild(renderField(f));
    const label = document.querySelector('label')!;
    const input = document.querySelector('input')!;
    expect(label.getAttribute('for')).toBe('email');
    expect(input.id).toBe('email');
    expect(input.hasAttribute('required')).toBe(true);
  });

  it('invalid field has aria-invalid=true + error message linked via aria-describedby', () => {
    const f = textField('email', 'Email', '', { invalid: true, errorText: 'Required' });
    document.body.appendChild(renderField(f));
    const input = document.querySelector('input')!;
    const err = document.querySelector('#email-msg')!;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('email-msg');
    expect(err.textContent).toBe('Required');
  });

  it('selectField renders <select> with one <option> per choice', () => {
    const f = selectField('pay', 'Payment', 'upi', [{ value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }]);
    document.body.appendChild(renderField(f));
    const sel = document.querySelector('select')!;
    expect(sel.tagName).toBe('SELECT');
    expect(sel.querySelectorAll('option').length).toBe(2);
  });

  it('isFieldValid flags empty required fields', () => {
    const f = textField('email', 'Email', '', { required: true });
    expect(isFieldValid(f)).toBe(false);
  });
});

describe('DOM: dialog has focus management attrs', () => {
  it('dialog has aria-modal=true + aria-labelledby + aria-describedby', () => {
    const d = dialog({ id: 'signout', title: 'Sign out?', body: 'You will need to sign in again.', actions: [{ label: 'Cancel', kind: 'secondary' }, { label: 'Sign out', kind: 'destructive' }] });
    document.body.appendChild(renderDialog(d));
    const root = document.querySelector('[role="dialog"]')!;
    expect(root.getAttribute('aria-modal')).toBe('true');
    expect(root.getAttribute('aria-labelledby')).toBe('signout-title');
    expect(root.getAttribute('aria-describedby')).toBe('signout-body');
  });

  it('default focus points at the primary action button', () => {
    const d = dialog({ id: 'x', title: 't', body: 'b', actions: [{ label: 'OK', kind: 'primary' }] });
    document.body.appendChild(renderDialog(d));
    const primary = document.querySelector('#dlg-primary')!;
    expect(primary.hasAttribute('autofocus')).toBe(true);
  });
});

describe('DOM: focus ring (WCAG 2.4.7)', () => {
  it('default focus ring is a visible 2px solid outline with offset', () => {
    document.body.appendChild(renderFocusRing());
    const btn = document.querySelector('button')! as HTMLButtonElement;
    const style = btn.style;
    expect(style.outline).toMatch(/^2px solid /);
    expect(style.outlineOffset).toBe('2px');
  });

  it('focus ring colour matches the design token', () => {
    const btn = renderFocusRing();
    document.body.appendChild(btn);
    expect(btn.style.outline).toContain(focusRingColor());
    expect(focusRingColor()).toBe(COLOR.focus);
  });
});

describe('DOM: breadcrumb last item is the current page (no link)', () => {
  it('last item has screenId=null; consumer renders it as text, not <a>', () => {
    const b = breadcrumb([{ label: 'Home', screenId: 'Home' }, { label: 'Cart', screenId: 'Cart' }]);
    expect(b.items[b.items.length - 1]!.screenId).toBeNull();
  });
});

describe('DOM: palette + contrast (visual)', () => {
  it('every PALETTE_AA_PAIRS entry has a passing-AA ratio', () => {
    for (const p of PALETTE_AA_PAIRS) {
      expect(passesAA(p.fg, p.bg, p.largeOnly ?? false)).toBe(true);
    }
  });

  it('light theme brand is the fresh-green token', () => {
    const t = theme('light');
    expect(t.color.brand).toBe('#059669');
  });

  it('dark theme body text on dark surface passes AA (the dark-mode guarantee)', () => {
    const t = theme('dark');
    expect(passesAA(t.color.text, t.color.surface)).toBe(true);
  });
});

describe('DOM: button attrs default to type=button (no accidental submit)', () => {
  it('buttonAttrs returns type=button by default', () => {
    const b = buttonAttrs('Continue');
    expect(b.type).toBe('button');
  });
});

describe('DOM: screen states are mutually exclusive', () => {
  it('ready + loading + empty + error are all distinct kinds', () => {
    const l = loading('Cart');
    const r = ready('Cart', { items: 0 });
    const e = empty('Cart', 'cart');
    const er = screenError('Cart', 'X', 'y');
    expect([l.kind, r.kind, e.kind, er.kind].sort()).toEqual(['empty', 'error', 'loading', 'ready']);
  });
});

describe('DOM: page meta + heading validator', () => {
  it('pageMeta returns title <= 60 chars (SEO limit)', () => {
    const m = pageMeta('Home');
    expect(m.title.length).toBeLessThanOrEqual(60);
  });

  it('validateHeadings flags missing h1', () => {
    const r = validateHeadings([{ level: 2, text: 'S' }]);
    expect(r.ok).toBe(false);
  });

  it('validateHeadings flags skipped levels', () => {
    const r = validateHeadings([{ level: 1, text: 'P' }, { level: 3, text: 'D' }]);
    expect(r.ok).toBe(false);
  });
});

describe('DOM: loading skeleton status text is screen-reader friendly', () => {
  it('every screen skeleton has a non-empty statusText for aria-busy', () => {
    const screens: Array<'Home' | 'Cart' | 'Orders' | 'Help'> = ['Home', 'Cart', 'Orders', 'Help'];
    for (const id of screens) {
      expect(loadingSkeleton(id).statusText).toMatch(/^Loading /);
    }
  });
});

describe('DOM: toast id uniqueness under repeated calls', () => {
  it('two toasts in the same tick get different ids', () => {
    const a = toast('success', 'x');
    const b = toast('success', 'x');
    expect(a.id).not.toBe(b.id);
  });
});

function renderErrorSummary(s: ReturnType<typeof errorSummary>): HTMLElement {
  const root = document.createElement('div');
  root.id = s.id;
  root.setAttribute('role', s.role);
  root.setAttribute('tabindex', String(s.tabindex));
  const h = document.createElement('h2');
  h.textContent = s.title;
  root.appendChild(h);
  const list = document.createElement('ul');
  for (const it of s.items) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.setAttribute('href', `#${it.fieldId}`);
    a.textContent = it.message;
    li.appendChild(a);
    list.appendChild(li);
  }
  root.appendChild(list);
  return root;
}

describe('DOM: error summary (WCAG 3.3.1 + WAI-ARIA APG)', () => {
  it('renders role=alert + tabindex=-1 so the consumer can focus it', () => {
    const s = errorSummary('There is a problem', [
      { fieldId: 'email', message: 'Enter an email address' },
      { fieldId: 'pin', message: 'Enter a 6-digit pincode' },
    ]);
    document.body.appendChild(renderErrorSummary(s));
    const root = document.querySelector('#error-summary')!;
    expect(root.getAttribute('role')).toBe('alert');
    expect(root.getAttribute('tabindex')).toBe('-1');
  });

  it('every item has a link whose href matches the fieldId', () => {
    const s = errorSummary('t', [
      { fieldId: 'email', message: 'm' },
      { fieldId: 'pincode', message: 'm' },
    ]);
    document.body.appendChild(renderErrorSummary(s));
    const links = Array.from(document.querySelectorAll('a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#email', '#pincode']);
  });

  it('invalidFields helper returns the fields that would appear in the summary', () => {
    const fields = [
      textField('email', 'Email', '', { required: true }),
      textField('phone', 'Phone', '123', { required: true }),
    ];
    const invalid = invalidFields(fields);
    expect(invalid.length).toBe(1);
    expect(invalid[0]!.id).toBe('email');
  });
});

describe('DOM: form field validateOn mode (WAI-ARIA + ux-pro-max)', () => {
  it('textField defaults to validateOn=blur (most fields)', () => {
    const f = textField('email', 'Email', '');
    expect(f.validateOn).toBe('blur');
  });

  it('selectField defaults to validateOn=blur', () => {
    const f = selectField('pay', 'Payment', 'upi', [{ value: 'upi', label: 'UPI' }]);
    expect(f.validateOn).toBe('blur');
  });

  it('validateOn can be overridden to submit, change, or never', () => {
    expect(textField('a', 'A', '', { validateOn: 'submit' }).validateOn).toBe('submit');
    expect(textField('a', 'A', '', { validateOn: 'change' }).validateOn).toBe('change');
    expect(textField('a', 'A', '', { validateOn: 'never' }).validateOn).toBe('never');
  });
});

describe('DOM: toast role=alert for errors (screen reader interrupt)', () => {
  it('error toast exposes role=alert so screen readers interrupt', () => {
    const t = toast('error', 'Payment failed');
    expect(t.role).toBe('alert');
  });

  it('warning toast also uses role=alert (high-priority feedback)', () => {
    const t = toast('warning', 'Cart expires in 2 minutes');
    expect(t.role).toBe('alert');
  });

  it('success + info toasts use role=status (polite, no interrupt)', () => {
    expect(toast('success', 'x').role).toBe('status');
    expect(toast('info', 'y').role).toBe('status');
  });
});
