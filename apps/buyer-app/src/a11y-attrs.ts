/**
 * A11y attrs helpers — single source of truth for the ARIA patterns this
 * app uses. Most modules return `statusText`; the consumer wraps it in
 * `liveRegion(text).attrs`. Field labels and dialog helpers live here too
 * so the ARIA vocabulary stays consistent.
 */

export interface LiveRegionAttrs {
  role: 'status';
  'aria-live': 'polite' | 'assertive';
  'aria-atomic': 'true';
  'aria-label': string;
}

export function liveRegion(text: string, urgent = false): { attrs: LiveRegionAttrs; text: string } {
  return {
    attrs: {
      role: 'status',
      'aria-live': urgent ? 'assertive' : 'polite',
      'aria-atomic': 'true',
      'aria-label': text,
    },
    text,
  };
}

export interface FieldLabelAttrs {
  id: string;
  htmlFor: string;
  /** Use when there is no visible <label>; the consumer applies aria-labelledby. */
  ariaLabel?: string;
  required: boolean;
  invalid: boolean;
  describedById?: string;
}

export function fieldLabel(id: string, opts: { required?: boolean; invalid?: boolean; ariaLabel?: string; describedById?: string } = {}): FieldLabelAttrs {
  return {
    id,
    htmlFor: id,
    required: opts.required ?? false,
    invalid: opts.invalid ?? false,
    ...(opts.ariaLabel ? { ariaLabel: opts.ariaLabel } : {}),
    ...(opts.describedById ? { describedById: opts.describedById } : {}),
  };
}

export interface ButtonAttrs {
  type: 'button' | 'submit' | 'reset';
  'aria-label'?: string;
  'aria-pressed'?: boolean;
  disabled: boolean;
}

export function buttonAttrs(label: string, opts: { type?: 'button' | 'submit' | 'reset'; pressed?: boolean; disabled?: boolean; ariaLabel?: string } = {}): ButtonAttrs {
  return {
    type: opts.type ?? 'button',
    disabled: opts.disabled ?? false,
    ...(opts.pressed != null ? { 'aria-pressed': opts.pressed } : {}),
    ...(opts.ariaLabel || label ? { 'aria-label': opts.ariaLabel ?? label } : {}),
  };
}
