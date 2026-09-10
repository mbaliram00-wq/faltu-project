/**
 * Form field view-model — label + value + error + hint + required.
 * Reusable across Checkout, Address book, Returns, Coupons, etc.
 * The consumer maps to <label htmlFor> / <input aria-invalid> /
 * aria-describedby=errorId for full a11y wiring.
 */

export type FieldKind = 'text' | 'email' | 'tel' | 'number' | 'password' | 'select' | 'textarea' | 'pincode';

/** When the consumer should validate the field. WAI-ARIA + ux-pro-max:
 *  blur for most fields, submit for forms with hard validation, change
 *  for fields with live preview (e.g. coupon code). */
export type ValidateOn = 'blur' | 'submit' | 'change' | 'never';

export interface FormFieldOption {
  value: string;
  label: string;
}

export interface FormField {
  id: string;
  kind: FieldKind;
  label: string;
  value: string;
  placeholder: string;
  required: boolean;
  invalid: boolean;
  errorText: string;
  hintText: string;
  /** For select fields. */
  options: readonly FormFieldOption[];
  /** When set, a stable aria-describedby target. */
  describedById: string;
  /** When the consumer should run validation. */
  validateOn: ValidateOn;
}

const MAX_LABEL = 40;
const DEFAULT_VALIDATE_ON: ValidateOn = 'blur';

export function textField(id: string, label: string, value: string, opts: { required?: boolean; invalid?: boolean; errorText?: string; hintText?: string; placeholder?: string; kind?: FieldKind; validateOn?: ValidateOn } = {}): FormField {
  if (label.length === 0) throw new Error('Form field label cannot be empty');
  if (label.length > MAX_LABEL) throw new Error(`Form field label too long (max ${MAX_LABEL})`);
  return {
    id,
    kind: opts.kind ?? 'text',
    label,
    value,
    placeholder: opts.placeholder ?? '',
    required: opts.required ?? false,
    invalid: opts.invalid ?? false,
    errorText: opts.errorText ?? '',
    hintText: opts.hintText ?? '',
    options: [],
    describedById: `${id}-msg`,
    validateOn: opts.validateOn ?? DEFAULT_VALIDATE_ON,
  };
}

export function selectField(id: string, label: string, value: string, options: readonly FormFieldOption[], opts: { required?: boolean; invalid?: boolean; errorText?: string; hintText?: string; validateOn?: ValidateOn } = {}): FormField {
  if (options.length === 0) throw new Error('Select field requires at least one option');
  const base = textField(id, label, value, opts);
  return { ...base, kind: 'select', options };
}

export function isFieldValid(field: FormField): boolean {
  if (field.required && field.value.trim().length === 0) return false;
  if (field.invalid) return false;
  return true;
}

/** Find all invalid fields in a list. Used by error-summary. */
export function invalidFields(fields: readonly FormField[]): FormField[] {
  return fields.filter((f) => !isFieldValid(f));
}
