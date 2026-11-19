/**
 * Navigation for the Faltu restaurant operations console.
 * A destination is shown only when its section is actually rendered for the
 * signed-in role and current outlet scope. This prevents dead nav links when
 * a role or account has no access to a section.
 */
export const PARTNER_NAVIGATION = [
  { label: 'Orders', target: 'board' },
  { label: 'Outlet status', target: 'intake-section' },
  { label: 'Menu', target: 'menu-section' },
  { label: 'Business insights', target: 'owner-hub' },
  { label: 'Ratings & feedback', target: 'feedback-section' },
  { label: 'Help centre', target: 'support-section' },
  { label: 'Finance', target: 'finance-section' },
  { label: 'Campaigns', target: 'grow-section' },
  { label: 'Outlets', target: 'outlets-section' },
  { label: 'Notifications', target: 'notifications-section' },
] as const;

export type PartnerNavigationItem = (typeof PARTNER_NAVIGATION)[number];

export function resolvePartnerNavigationItems(
  availableTargets: ReadonlySet<string>,
): PartnerNavigationItem[] {
  return PARTNER_NAVIGATION.filter((item) => availableTargets.has(item.target));
}
