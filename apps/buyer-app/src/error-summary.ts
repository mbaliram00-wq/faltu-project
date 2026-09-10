/**
 * Error summary — focusable container for failed-form validation.
 * WAI-ARIA APG + WCAG 3.3.1: when a form has multiple errors, render a
 * summary at the top with `role="alert"`, a heading, and links to each
 * invalid field. After failed submit, the consumer moves focus here so
 * screen-reader + keyboard users land in the right place.
 */

export interface ErrorSummaryItem {
  /** Must match the FormField.id of the invalid input. */
  fieldId: string;
  /** Short error string the consumer renders inside the link. */
  message: string;
}

export interface ErrorSummary {
  id: string;
  /** role=alert so screen readers announce when it appears. */
  role: 'alert';
  /** Consumer moves focus here on submit. */
  tabindex: -1;
  /** Stable live-region copy. */
  statusText: string;
  title: string;
  items: readonly ErrorSummaryItem[];
  /** Set true after the consumer has moved focus to this element. */
  focusable: boolean;
}

const MAX_ITEMS = 20;

export function errorSummary(title: string, items: readonly ErrorSummaryItem[]): ErrorSummary {
  if (items.length === 0) throw new Error('Error summary requires at least one item');
  if (items.length > MAX_ITEMS) throw new Error(`Error summary supports at most ${MAX_ITEMS} items`);
  if (items.some((i) => i.fieldId.length === 0)) throw new Error('Every error item needs a fieldId');
  return {
    id: 'error-summary',
    role: 'alert',
    tabindex: -1,
    statusText: `${items.length} error${items.length === 1 ? '' : 's'} in this form`,
    title,
    items,
    focusable: true,
  };
}
