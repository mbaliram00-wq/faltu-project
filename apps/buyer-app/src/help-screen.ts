/**
 * Help screen — WCAG 2.2 "Consistent Help": one entry point reachable from
 * every screen, same location, same affordance. Order of items matches the
 * help catalog (FAQ → contact → safety → legal).
 */

export interface HelpItem {
  id: string;
  label: string;
  /** Stable copy for `role="status" aria-atomic="true"`. */
  statusText: string;
}

export const HELP_ITEMS: readonly HelpItem[] = [
  { id: 'faq', label: 'Frequently asked questions', statusText: 'Open frequently asked questions' },
  { id: 'contact', label: 'Contact support', statusText: 'Open contact support' },
  { id: 'safety', label: 'Safety & emergency', statusText: 'Open safety and emergency' },
  { id: 'legal', label: 'Terms & privacy', statusText: 'Open terms and privacy' },
] as const;

export interface HelpScreen {
  items: readonly HelpItem[];
  statusText: string;
}

export function helpScreen(): HelpScreen {
  return { items: HELP_ITEMS, statusText: `${HELP_ITEMS.length} help topics` };
}
