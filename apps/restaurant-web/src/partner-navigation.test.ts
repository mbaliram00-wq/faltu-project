import { describe, expect, it } from 'vitest';
import { PARTNER_NAVIGATION, resolvePartnerNavigationItems } from './partner-navigation.js';

describe('restaurant partner navigation', () => {
  it('maps each label to a unique, real section target', () => {
    const targets = PARTNER_NAVIGATION.map((item) => item.target);
    expect(new Set(targets).size).toBe(targets.length);
    expect(targets).toContain('intake-section');
    expect(targets).toContain('notifications-section');
    expect(targets).toContain('outlets-section');
  });

  it('omits destinations that are not rendered for the current role or outlet scope', () => {
    const available = new Set(['board', 'intake-section', 'finance-section']);
    expect(resolvePartnerNavigationItems(available).map((item) => item.label)).toEqual([
      'Orders',
      'Outlet status',
      'Finance',
    ]);
  });

  it('does not claim web staff administration when the web console only exposes outlet scope', () => {
    expect(PARTNER_NAVIGATION.some((item) => /staff/i.test(item.label))).toBe(false);
  });
});
