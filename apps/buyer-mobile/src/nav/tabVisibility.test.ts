import { describe, expect, it } from 'vitest';
import { shouldShowTabBar } from './tabVisibility';

describe('shouldShowTabBar', () => {
  it.each([
    ['home', 'home'],
    ['home', 'homeMain'],
    ['search', 'search'],
    ['search', 'searchMain'],
    ['cart', 'cart'],
    ['cart', 'cartMain'],
    ['orders', 'orders'],
    ['orders', 'ordersMain'],
    ['profile', 'profile'],
    ['profile', 'profileMain'],
  ] as const)('shows the dock at tab root %s/%s', (tab, leaf) => {
    expect(shouldShowTabBar(tab, leaf)).toBe(true);
  });

  it.each([
    ['home', 'restaurant'],
    ['home', 'storeDetail'],
    ['home', 'productDetail'],
    ['home', 'addressPicker'],
    ['home', 'offers'],
    ['home', 'notifications'],
    ['search', 'productDetail'],
    ['cart', 'auth'],
    ['cart', 'checkout'],
    ['cart', 'orderSuccess'],
    ['orders', 'orderDetail'],
    ['orders', 'orderTracking'],
    ['orders', 'returns'],
    ['profile', 'editProfile'],
    ['profile', 'settings'],
    ['profile', 'notificationSettings'],
    ['profile', 'favorites'],
    ['profile', 'help'],
    ['profile', 'privacy'],
    ['unknown', 'homeMain'],
  ] as const)('hides the dock on nested route %s/%s', (tab, leaf) => {
    expect(shouldShowTabBar(tab, leaf)).toBe(false);
  });
});
