import { describe, expect, it } from 'vitest';
import { canEditPickProgress, canOperateFloor, showsOpsMutations, surfaceFor, tabsFor } from './role-surface';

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

describe('floor workflow ownership', () => {
  it('keeps pick and pack work out of the partner/manager operations surface', () => {
    expect(canOperateFloor(surfaceFor('partner'))).toBe(false);
    expect(canOperateFloor(surfaceFor('manager'))).toBe(false);
    expect(canEditPickProgress(surfaceFor('partner'))).toBe(false);
    expect(canEditPickProgress(surfaceFor('manager'))).toBe(false);
  });

  it('assigns pick progress writes only to picker role', () => {
    expect(canOperateFloor(surfaceFor('picker'))).toBe(true);
    expect(canEditPickProgress(surfaceFor('picker'))).toBe(true);
    expect(canOperateFloor(surfaceFor('packer'))).toBe(true);
    expect(canEditPickProgress(surfaceFor('packer'))).toBe(false);
  });
});
