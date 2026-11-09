import { describe, expect, it } from 'vitest';
import { floorActionsFor, showsOpsMutations, surfaceFor, tabsFor } from './role-surface';

describe('tabsFor', () => {
  it('hides earnings on the floor', () => {
    expect(tabsFor('floor-pick')).not.toContain('statements');
    expect(tabsFor(surfaceFor('packer'))).not.toContain('statements');
    expect(tabsFor('ops')).not.toContain('statements');
    expect(tabsFor('ops')).toContain('catalog');
    expect(tabsFor('floor-pick')).not.toContain('catalog');
    expect(showsOpsMutations('floor-pick')).toBe(false);
  });

  it('keeps store operations and floor fulfillment separate', () => {
    expect(surfaceFor('partner')).toBe('ops');
    expect(surfaceFor('manager')).toBe('ops');
    expect(surfaceFor('picker')).toBe('floor-pick');
    expect(surfaceFor('packer')).toBe('floor-pack');
    expect(showsOpsMutations('ops')).toBe(true);
    expect(showsOpsMutations('floor-pick')).toBe(false);
    expect(showsOpsMutations('floor-pack')).toBe(false);
  });
});

describe('floor action ownership', () => {
  it('keeps picking actions with picker and packing actions with packer', () => {
    expect(floorActionsFor('partner')).toBe('none');
    expect(floorActionsFor('manager')).toBe('none');
    expect(floorActionsFor('picker')).toBe('picker');
    expect(floorActionsFor('packer')).toBe('packer');
  });
});
