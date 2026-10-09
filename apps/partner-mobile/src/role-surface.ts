import { showsOpsMutations, surfaceFor, type OpsSurface } from '@faltu/utils/ops';

export type Surface = OpsSurface;
export type PartnerTab = 'dashboard' | 'orders' | 'inventory' | 'catalog' | 'statements' | 'more';

const FLOOR_TABS: PartnerTab[] = ['dashboard', 'orders', 'inventory', 'more'];
const OPS_TABS: PartnerTab[] = ['dashboard', 'orders', 'inventory', 'catalog', 'more'];

export { showsOpsMutations, surfaceFor };

export function tabsFor(surface: Surface): PartnerTab[] {
  return surface === 'ops' ? OPS_TABS : FLOOR_TABS;
}
