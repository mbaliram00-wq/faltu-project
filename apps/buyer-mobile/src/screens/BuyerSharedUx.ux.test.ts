// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const empty = read('../components/EmptyStateView.tsx');
const categoryRail = read('../components/CategoryRail.tsx');
const returns = read('./ReturnsScreen.tsx');
const profile = read('./ProfileScreen.tsx');
const privacy = read('./PrivacyScreen.tsx');
const editProfile = read('./EditProfileScreen.tsx');
const addressPicker = read('./AddressPickerScreen.tsx');
const help = read('./HelpScreen.tsx');
const favorites = read('./FavoritesScreen.tsx');
const notificationSettings = read('./NotificationSettingsScreen.tsx');
const notifications = read('./NotificationsScreen.tsx');
const priceText = read('../components/PriceText.tsx');
const buyerApi = read('../hooks/useBuyerApi.ts');

describe('shared UX contract for latest buyer slice', () => {
  it('EmptyStateView supports error kind with dedicated copy keys', () => {
    expect(empty).toContain("'error' |");
    expect(empty).toContain("error: { title: 'empty.errorTitle'");
    expect(empty).toContain("icon: 'alert-circle'");
  });

  it('CategoryRail uses localized item counts', () => {
    expect(categoryRail).toContain("t(item.count === 1 ? 'category.item' : 'category.items')");
  });

  it('ReturnsScreen localizes resolution status and quantity labels', () => {
    expect(returns).toContain("REJECTED: 'returns.resolution.rejected'");
    expect(returns).toContain("t('returns.seeStatusBelow')");
    expect(returns).toContain("t('cart.quantity')");
  });

  it('ProfileScreen has localized busy logout dialog and track label', () => {
    expect(profile).toContain('loggingOut');
    expect(profile).toContain('loading={loggingOut}');
    expect(profile).toContain("t('profile.track')");
    expect(profile).toContain('Promise.allSettled');
  });

  it('PrivacyScreen uses localized dialog bodies and unknown device fallback', () => {
    expect(privacy).toContain("t('privacy.revokeBody')");
    expect(privacy).toContain("t('privacy.deleteKeyBody')");
    expect(privacy).toContain("t('privacy.unknownDevice')");
  });

  it('EditProfileScreen uses shared discard dialog instead of Alert', () => {
    expect(editProfile).not.toContain('Alert');
    expect(editProfile).toContain("body={t('edit.discardBody')}");
  });

  it('AddressPickerScreen removes with guarded dialog and current-location busy state', () => {
    expect(addressPicker).not.toContain('Alert');
    expect(addressPicker).toContain('removeTarget');
    expect(addressPicker).toContain('removing');
    expect(addressPicker).toContain('disabled={locating}');
    expect(addressPicker).toContain('accessibilityState={{ disabled: locating, busy: locating }}');
  });

  it('HelpScreen localizes cancel toasts and time formatting without native Alert', () => {
    expect(help).not.toContain("'Cancelled — refund initiated'");
    expect(help).not.toContain("'Order cancelled'");
    expect(help).toContain("t('help.cancelledWithRefund')");
    expect(help).toContain("t('help.cancelled')");
    expect(help).toContain('formatOrderTimestamp(');
    expect(help).toContain('cancelBusy');
    expect(help).toContain('loading={cancelBusy}');
  });

  it('FavoritesScreen guards add-all and surfaces update failure toast', () => {
    expect(favorites).toContain('addAllBusy');
    expect(favorites).toContain('disabled={addAllBusy}');
    expect(favorites).toContain("t('favorites.updateFailed')");
  });

  it('NotificationsScreen marks decorative icons inaccessible', () => {
    expect(notifications).toContain('importantForAccessibility="no"');
  });

  it('PriceText avoids floating point division', () => {
    expect(priceText).toContain('Math.floor(abs / 100)');
  });

  it('useBuyerApi does not swallow cart/home/city transport errors', () => {
    expect(buyerApi).not.toContain('catch { return null; }');
    expect(buyerApi).not.toContain(".catch(() => [] as CityConfig[])");
    expect(buyerApi).not.toContain('loadCart: async');
  });

  it('NotificationSettings disables permission row while request is busy', () => {
    expect(notificationSettings).toContain('permissionBusy');
    expect(notificationSettings).toContain('disabled={permissionBusy}');
  });
});
