import { showsOpsMutations, surfaceFor, type OpsSurface } from '@faltu/utils/ops';

export type Surface = OpsSurface;
export type PartnerTab = 'dashboard' | 'orders' | 'inventory' | 'catalog' | 'statements' | 'more';

const FLOOR_TABS: PartnerTab[] = ['dashboard', 'orders', 'inventory', 'more'];
const OPS_TABS: PartnerTab[] = ['dashboard', 'orders', 'inventory', 'catalog', 'more'];

export { showsOpsMutations, surfaceFor };

export function tabsFor(surface: Surface): PartnerTab[] {
  return surface === 'ops' ? OPS_TABS : FLOOR_TABS;
}

/** Dark-store partner/manager console never claims or operates picker/packer floor tasks. */
export function floorActionsFor(role: string | null | undefined): 'picker' | 'packer' | 'none' {
  if (role === 'picker') return 'picker';
  if (role === 'packer') return 'packer';
  return 'none';
}

/** Store roles whose backend transition matrix permits accepting a paid grocery order. */
export function canAcceptStoreOrder(role: string | null | undefined): boolean {
  return role === 'partner' || role === 'manager' || role === 'admin';
}
