/**
 * Only tab-root routes may display the persistent bottom dock.
 * Nested detail, checkout, tracking and settings screens intentionally hide it.
 */
const ROOT_ROUTES_BY_TAB: Readonly<Record<string, readonly string[]>> = {
  home: ['home', 'homeMain'],
  search: ['search', 'searchMain'],
  cart: ['cart', 'cartMain'],
  orders: ['orders', 'ordersMain'],
  profile: ['profile', 'profileMain'],
};

export function shouldShowTabBar(tabRouteName: string, leafRouteName: string): boolean {
  return ROOT_ROUTES_BY_TAB[tabRouteName]?.includes(leafRouteName) ?? false;
}
