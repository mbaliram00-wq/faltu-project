import { describe, it, expect } from 'vitest';
import { breadcrumb } from './breadcrumb.js';

describe('breadcrumb', () => {
  it('builds a trail with a current (null screenId) last item', () => {
    const b = breadcrumb([
      { label: 'Home', screenId: 'Home' },
      { label: 'Orders', screenId: 'Orders' },
      { label: 'Order #123', screenId: null },
    ]);
    expect(b.items.length).toBe(3);
    expect(b.items[2]!.screenId).toBeNull();
  });

  it('auto-marks the last item as current if not set', () => {
    const b = breadcrumb([
      { label: 'Home', screenId: 'Home' },
      { label: 'Cart', screenId: 'Cart' },
    ]);
    expect(b.items[1]!.screenId).toBeNull();
  });

  it('rejects empty trail', () => {
    expect(() => breadcrumb([])).toThrow();
  });

  it('rejects trails over 5 items', () => {
    expect(() =>
      breadcrumb([
        { label: 'a', screenId: 'Home' },
        { label: 'b', screenId: 'Home' },
        { label: 'c', screenId: 'Home' },
        { label: 'd', screenId: 'Home' },
        { label: 'e', screenId: 'Home' },
        { label: 'f', screenId: null },
      ])
    ).toThrow();
  });

  it('statusText uses > separator for screen-reader-friendly output', () => {
    const b = breadcrumb([{ label: 'Home', screenId: 'Home' }, { label: 'Help', screenId: null }]);
    expect(b.statusText).toBe('Breadcrumb: Home > Help');
  });
});
