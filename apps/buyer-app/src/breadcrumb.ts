/**
 * Breadcrumb view-model — for deep navigation (Orders > Order #123 > Returns).
 * Maps to <nav aria-label="Breadcrumb"><ol>…<li><a>…</li></ol></nav>.
 */

import type { ScreenId } from './screens.js';

export interface BreadcrumbItem {
  label: string;
  /** When set, the item is a link; null = current page (rendered as text). */
  screenId: ScreenId | null;
}

export interface Breadcrumb {
  items: readonly BreadcrumbItem[];
  /** Stable live-region copy. */
  statusText: string;
}

const MAX_ITEMS = 5;

export function breadcrumb(items: readonly BreadcrumbItem[]): Breadcrumb {
  if (items.length === 0) throw new Error('Breadcrumb needs at least one item');
  if (items.length > MAX_ITEMS) throw new Error(`Breadcrumb supports at most ${MAX_ITEMS} items`);
  const current = items[items.length - 1]!;
  if (current.screenId !== null) {
    // Auto-mark the last item as the current page if not explicitly set
    return {
      items: items.map((it, i) => (i === items.length - 1 ? { ...it, screenId: null } : it)),
      statusText: `Breadcrumb: ${items.map((i) => i.label).join(' > ')}`,
    };
  }
  return {
    items,
    statusText: `Breadcrumb: ${items.map((i) => i.label).join(' > ')}`,
  };
}
