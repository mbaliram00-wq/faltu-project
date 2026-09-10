/**
 * Form validation: per-field rules, validate-on-blur, error summary.
 * WCAG 3.3.1 (Error Identification), 3.3.3 (Error Suggestion), 4.1.3 (Status Messages).
 * ponytail: rule-based, no per-form config. Re-render error summary on submit.
 */

import { escapeHtml } from '@faltu/utils/ui';

export type Rule = (value: string) => string | null;

export const required: Rule = (v) => (v.trim() ? null : 'Required');
export const email: Rule = (v) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'Enter a valid email';
export const minLen = (n: number): Rule => (v) =>
  v.length >= n ? null : `At least ${n} characters`;
export const maxLen = (n: number): Rule => (v) =>
  v.length <= n ? null : `At most ${n} characters`;
export const numeric: Rule = (v) =>
  /^-?\d+(\.\d+)?$/.test(v) ? null : 'Numbers only';
export const latRange: Rule = (v) => {
  const n = Number(v);
  return n >= -90 && n <= 90 ? null : 'Latitude must be -90 to 90';
};
export const lngRange: Rule = (v) => {
  const n = Number(v);
  return n >= -180 && n <= 180 ? null : 'Longitude must be -180 to 180';
};

export interface FieldConfig {
  name: string;
  rules: Rule[];
}

export interface FieldState {
  name: string;
  value: string;
  error: string | null;
  touched: boolean;
}

export type ValidateOn = 'blur' | 'submit' | 'change' | 'never';

export function validateField(value: string, rules: Rule[]): string | null {
  for (const rule of rules) {
    const err = rule(value);
    if (err) return err;
  }
  return null;
}

export function bindForm(
  form: HTMLFormElement,
  config: FieldConfig[],
  onSubmit: (values: Record<string, string>) => void | Promise<void>,
  opts: { validateOn?: ValidateOn } = {}
): () => void {
  const validateOn: ValidateOn = opts.validateOn ?? 'blur';
  const states = new Map<string, FieldState>();
  for (const c of config) {
    const el = form.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${c.name}"]`);
    states.set(c.name, { name: c.name, value: el?.value ?? '', error: null, touched: false });
  }

  const showFieldError = (name: string) => {
    const s = states.get(name);
    if (!s) return;
    const el = form.querySelector<HTMLInputElement>(`[name="${name}"]`);
    const msgEl = form.querySelector<HTMLElement>(`[data-error-for="${name}"]`);
    if (!el) return;
    if (s.error && s.touched) {
      el.setAttribute('aria-invalid', 'true');
      el.setAttribute('aria-describedby', msgEl?.id || '');
      if (msgEl) msgEl.textContent = s.error;
    } else {
      el.removeAttribute('aria-invalid');
      if (msgEl) msgEl.textContent = '';
    }
  };

  const showSummary = () => {
    const errors = Array.from(states.values()).filter((s) => s.error);
    const summary = form.querySelector<HTMLElement>('[data-error-summary]');
    if (!summary) return;
    if (errors.length === 0) {
      summary.hidden = true;
      summary.innerHTML = '';
      return;
    }
    summary.hidden = false;
    summary.setAttribute('tabindex', '-1');
    summary.setAttribute('role', 'alert');
    summary.innerHTML = `
      <strong>Please fix ${errors.length} ${errors.length === 1 ? 'error' : 'errors'}:</strong>
      <ul>${errors.map((s) => `<li><a href="#field-${s.name}">${escapeHtml(s.error ?? '')}</a></li>`).join('')}</ul>`;
  };

  for (const c of config) {
    const el = form.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${c.name}"]`);
    if (!el) continue;
    const validate = () => {
      const s = states.get(c.name);
      if (!s) return;
      s.value = el.value;
      s.error = validateField(s.value, c.rules);
      showFieldError(c.name);
    };
    if (validateOn === 'blur' || validateOn === 'change') {
      el.addEventListener(validateOn, () => {
        const s = states.get(c.name);
        if (s) s.touched = true;
        validate();
      });
    }
    el.addEventListener('input', () => {
      const s = states.get(c.name);
      if (s) s.value = el.value;
    });
  }

  const handleSubmit = (ev: SubmitEvent) => {
    ev.preventDefault();
    let firstInvalid: string | null = null;
    for (const c of config) {
      const s = states.get(c.name);
      if (!s) continue;
      s.touched = true;
      s.error = validateField(s.value, c.rules);
      showFieldError(c.name);
      if (s.error && !firstInvalid) firstInvalid = c.name;
    }
    showSummary();
    if (firstInvalid) {
      const el = form.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`);
      el?.focus();
      const summary = form.querySelector<HTMLElement>('[data-error-summary]');
      summary?.focus();
      return;
    }
    const values: Record<string, string> = {};
    for (const [k, v] of states) values[k] = v.value;
    void onSubmit(values);
  };

  form.addEventListener('submit', handleSubmit);
  return () => form.removeEventListener('submit', handleSubmit);
}
