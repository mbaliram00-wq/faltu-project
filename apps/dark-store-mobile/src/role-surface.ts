import { showsOpsMutations, surfaceFor, type OpsSurface } from '@faltu/utils/ops';

export type Surface = OpsSurface;
export type PartnerTab = 'dashboard' | 'orders' | 'inventory' | 'catalog' | 'statements' | 'more';

const FLOOR_TABS: PartnerTab[] = ['dashboard', 'orders', 'inventory', 'more'];
const OPS_TABS: PartnerTab[] = ['dashboard', 'orders', 'inventory', 'catalog', 'more'];

export { showsOpsMutations, surfaceFor };

export function tabsFor(surface: Surface): PartnerTab[] {
  return surface === 'ops' ? OPS_TABS : FLOOR_TABS;
}

/** Floor tasks are executed in the dedicated picker/packer app, not the ops console. */
export function canOperateFloor(surface: Surface): boolean {
  return surface === 'floor-pick' || surface === 'floor-pack';
}

/** The dark-store ops surface can observe pick progress but never edit it. */
export function canEditPickProgress(surface: Surface): boolean {
  return surface === 'floor-pick';
}
