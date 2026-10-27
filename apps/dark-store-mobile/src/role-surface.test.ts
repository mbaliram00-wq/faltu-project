import { describe, expect, it } from 'vitest';
import { showsOpsMutations, surfaceFor, tabsFor } from './role-surface';

describe('tabsFor', () => {
  it('hides earnings on the floor', () => {
    expect(tabsFor('floor-pick')).not.toContain('statements');
    expect(tabsFor(surfaceFor('packer'))).not.toContain('statements');
    expect(tabsFor('ops')).not.toContain('statements');
    expect(tabsFor('ops')).toContain('catalog');
    expect(tabsFor('floor-pick')).not.toContain('catalog');
    expect(showsOpsMutations('floor-pick')).toBe(false);
  });
});
