import { describe, it, expect } from 'vitest';
import { tabs } from './tabs.js';

const ITEMS = [
  { id: 'upcoming', label: 'Upcoming', disabled: false },
  { id: 'delivered', label: 'Delivered', disabled: false },
  { id: 'returned', label: 'Returned', disabled: false },
];

describe('tabs', () => {
  it('marks the active tab with aria-selected=true and tabindex=0', () => {
    const v = tabs(ITEMS, 'delivered');
    const active = v.list.items.find((t) => t.id === 'delivered')!;
    const inactive = v.list.items.find((t) => t.id === 'upcoming')!;
    expect(active['aria-selected']).toBe(true);
    expect(active.tabindex).toBe(0);
    expect(inactive['aria-selected']).toBe(false);
    expect(inactive.tabindex).toBe(-1);
  });

  it('roving tabindex: only one tab is tabindex=0', () => {
    const v = tabs(ITEMS, 'returned');
    const focusable = v.list.items.filter((t) => t.tabindex === 0);
    expect(focusable.length).toBe(1);
  });

  it('ArrowRight moves to the next non-disabled tab', () => {
    const v = tabs(ITEMS, 'upcoming');
    const next = v.onKey(ITEMS, 'upcoming', 'ArrowRight');
    expect(next).toBe('delivered');
  });

  it('ArrowLeft wraps to the previous non-disabled tab', () => {
    const v = tabs(ITEMS, 'upcoming');
    const prev = v.onKey(ITEMS, 'upcoming', 'ArrowLeft');
    expect(prev).toBe('returned');
  });

  it('Home jumps to first non-disabled, End to last', () => {
    const v = tabs(ITEMS, 'delivered');
    expect(v.onKey(ITEMS, 'delivered', 'Home')).toBe('upcoming');
    expect(v.onKey(ITEMS, 'delivered', 'End')).toBe('returned');
  });

  it('skips disabled tabs in key navigation', () => {
    const items = [
      { id: 'a', label: 'A', disabled: false },
      { id: 'b', label: 'B', disabled: true },
      { id: 'c', label: 'C', disabled: false },
    ];
    const v = tabs(items, 'a');
    expect(v.onKey(items, 'a', 'ArrowRight')).toBe('c');
  });

  it('every panel has aria-labelledby pointing at its tab', () => {
    const v = tabs(ITEMS, 'delivered');
    for (const p of v.panels) {
      expect(p['aria-labelledby']).toBe(p.id.replace('tabpanel-', ''));
    }
  });

  it('only the active panel is visible; others are hidden', () => {
    const v = tabs(ITEMS, 'delivered');
    const visible = v.panels.filter((p) => !p.hidden);
    expect(visible.length).toBe(1);
    expect(visible[0]!.id).toBe('tabpanel-delivered');
  });

  it('rejects empty tab lists', () => {
    expect(() => tabs([], 'x')).toThrow();
  });

  it('rejects an activeId not in the list', () => {
    expect(() => tabs(ITEMS, 'unknown')).toThrow();
  });

  it('rejects more than 8 tabs', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, label: `T${i}`, disabled: false }));
    expect(() => tabs(many, 't0')).toThrow();
  });

  it('statusText is stable copy for the live region', () => {
    const v = tabs(ITEMS, 'delivered');
    expect(v.statusText).toBe('Tab Delivered selected');
  });

  it('vertical orientation surfaces aria-orientation=vertical', () => {
    const v = tabs(ITEMS, 'upcoming', { orientation: 'vertical' });
    expect(v.list['aria-orientation']).toBe('vertical');
  });

  it('manual activation mode is accepted without throwing', () => {
    const v = tabs(ITEMS, 'upcoming', { activation: 'manual' });
    expect(v.currentId).toBe('upcoming');
  });

  it('active panel is the only one with hidden=false', () => {
    const v = tabs(ITEMS, 'returned');
    const visible = v.panels.filter((p) => !p.hidden);
    expect(visible.length).toBe(1);
    expect(visible[0]!['aria-labelledby']).toBe('returned');
  });
});
