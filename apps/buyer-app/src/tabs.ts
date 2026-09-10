/**
 * Tabs view-model — WAI-ARIA Authoring Practices for tabs.
 *   - role=tablist on the container
 *   - role=tab on each item, aria-selected=true|false
 *   - role=tabpanel on each panel, aria-labelledby= tabId
 *   - Arrow Left/Right (or Up/Down for vertical) + Home + End keyboard nav
 *   - Roving tabindex: only the active tab has tabindex=0
 * The module returns everything the consumer needs: the list (with attrs),
 * the keymap, and per-panel wiring.
 */

export type TabsOrientation = 'horizontal' | 'vertical';
export type TabsActivation = 'auto' | 'manual';

export interface TabItem {
  id: string;
  label: string;
  /** Disabled tabs are skipped in keyboard nav and rendered as aria-disabled. */
  disabled: boolean;
}

export interface TabList {
  role: 'tablist';
  'aria-orientation': TabsOrientation;
  items: readonly Tab[];
}

export interface Tab {
  id: string;
  role: 'tab';
  'aria-selected': boolean;
  'aria-controls': string;
  tabindex: 0 | -1;
  'aria-disabled': boolean;
  label: string;
}

export interface TabPanel {
  id: string;
  role: 'tabpanel';
  'aria-labelledby': string;
  tabindex: 0;
  hidden: boolean;
}

export type TabsKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

export interface TabsView {
  list: TabList;
  panels: readonly TabPanel[];
  /** True when the current tab is keyboard-focusable (roving tabindex). */
  currentId: string;
  /** Stable live-region copy for screen readers. */
  statusText: string;
  /** Compute the next tab id given a key press. Disabled tabs are skipped. */
  onKey(items: readonly TabItem[], currentId: string, key: TabsKey): string;
}

const MAX_TABS = 8;

function nextId(items: readonly TabItem[], from: string, delta: number): string {
  if (items.length === 0) return from;
  const idx = items.findIndex((i) => i.id === from);
  const start = idx === -1 ? 0 : idx;
  for (let step = 1; step <= items.length; step++) {
    const i = (start + delta * step + items.length * 2) % items.length;
    if (!items[i]!.disabled) return items[i]!.id;
  }
  return from;
}

export function tabs(
  items: readonly TabItem[],
  activeId: string,
  opts: { orientation?: TabsOrientation; activation?: TabsActivation } = {},
): TabsView {
  if (items.length === 0) throw new Error('Tabs requires at least one item');
  if (items.length > MAX_TABS) throw new Error(`Tabs supports at most ${MAX_TABS} items`);
  if (!items.some((i) => i.id === activeId)) throw new Error(`activeId "${activeId}" not in items`);
  const orientation = opts.orientation ?? 'horizontal';

  const list: TabList = {
    role: 'tablist',
    'aria-orientation': orientation,
    items: items.map((it) => ({
      id: it.id,
      role: 'tab',
      'aria-selected': it.id === activeId,
      'aria-controls': `tabpanel-${it.id}`,
      tabindex: it.id === activeId ? 0 : -1,
      'aria-disabled': it.disabled,
      label: it.label,
    })),
  };

  const panels: TabPanel[] = items.map((it) => ({
    id: `tabpanel-${it.id}`,
    role: 'tabpanel',
    'aria-labelledby': it.id,
    tabindex: 0,
    hidden: it.id !== activeId,
  }));

  const current = items.find((i) => i.id === activeId)!;
  const statusText = `Tab ${current.label} selected`;

  return {
    list,
    panels,
    currentId: activeId,
    statusText,
    onKey(allItems, currentId, key): string {
      if (opts.activation === 'manual' && key !== 'Home' && key !== 'End') {
        // Manual activation: arrows only move focus, not selection.
        // (Selection is applied by Enter/Space in the consumer.)
      }
      switch (key) {
        case 'ArrowLeft':
        case 'ArrowUp':
          return orientation === 'vertical' ? nextId(allItems, currentId, -1) : nextId(allItems, currentId, -1);
        case 'ArrowRight':
        case 'ArrowDown':
          return nextId(allItems, currentId, 1);
        case 'Home':
          return allItems.find((i) => !i.disabled)?.id ?? currentId;
        case 'End':
          return [...allItems].reverse().find((i) => !i.disabled)?.id ?? currentId;
      }
    },
  };
}
