// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { bindForm, required, email, latRange, lngRange, numeric, minLen, maxLen } from './validate';

function makeForm(): HTMLFormElement {
  const form = document.createElement('form');
  form.innerHTML = `
    <div data-error-summary class="form-error-summary" hidden></div>
    <label>Email <input name="email" type="email" /></label>
    <div data-error-for="email" class="field-error" id="email-msg"></div>
    <label>Lat <input name="lat" /></label>
    <div data-error-for="lat" class="field-error" id="lat-msg"></div>
    <button type="submit">Submit</button>
  `;
  document.body.appendChild(form);
  return form;
}

describe('validate rules', () => {
  it('required rejects empty', () => {
    expect(required('')).toBe('Required');
    expect(required('   ')).toBe('Required');
  });
  it('required accepts non-empty', () => {
    expect(required('a')).toBeNull();
  });
  it('email accepts valid', () => {
    expect(email('a@b.co')).toBeNull();
  });
  it('email rejects invalid', () => {
    expect(email('not-an-email')).toMatch(/valid email/i);
  });
  it('latRange checks -90 to 90', () => {
    expect(latRange('91')).toBeTruthy();
    expect(latRange('-91')).toBeTruthy();
    expect(latRange('45')).toBeNull();
  });
  it('lngRange checks -180 to 180', () => {
    expect(lngRange('181')).toBeTruthy();
    expect(lngRange('77.03')).toBeNull();
  });
  it('numeric accepts digits', () => {
    expect(numeric('123.45')).toBeNull();
    expect(numeric('abc')).toBeTruthy();
  });
  it('minLen / maxLen', () => {
    expect(minLen(3)('ab')).toBeTruthy();
    expect(maxLen(5)('abcdef')).toBeTruthy();
  });
});

describe('bindForm', () => {
  it('marks fields invalid on submit when empty', () => {
    const form = makeForm();
    let submitted = false;
    bindForm(form, [
      { name: 'email', rules: [required, email] },
      { name: 'lat', rules: [required, latRange] },
    ], () => { submitted = true; });
    form.requestSubmit();
    expect(submitted).toBe(false);
    const emailEl = form.querySelector<HTMLInputElement>('[name="email"]');
    expect(emailEl?.getAttribute('aria-invalid')).toBe('true');
  });

  it('submits when valid', () => {
    const form = document.createElement('form');
    form.innerHTML = `
      <div data-error-summary class="form-error-summary" hidden></div>
      <label>Email <input name="email" type="email" value="a@b.co" /></label>
      <div data-error-for="email" class="field-error" id="email-msg"></div>
      <label>Lat <input name="lat" value="28.46" /></label>
      <div data-error-for="lat" class="field-error" id="lat-msg"></div>
      <button type="submit">Submit</button>
    `;
    document.body.appendChild(form);
    let submitted: Record<string, string> | null = null;
    bindForm(form, [
      { name: 'email', rules: [required, email] },
      { name: 'lat', rules: [required, latRange] },
    ], (values) => { submitted = values; });
    form.requestSubmit();
    expect(submitted).toEqual({ email: 'a@b.co', lat: '28.46' });
  });

  it('shows error summary on submit', () => {
    const form = makeForm();
    bindForm(form, [
      { name: 'email', rules: [required] },
    ], () => {});
    form.requestSubmit();
    const summary = form.querySelector('[data-error-summary]') as HTMLElement;
    expect(summary.hidden).toBe(false);
    expect(summary.innerHTML).toMatch(/fix 1 error/i);
  });
});
