// Source-contract tests for buyer screens and shared controls completed in the final localization pass.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const category = read('./CategoryGridScreen.tsx');
const success = read('./OrderSuccessScreen.tsx');
const address = read('./AddressPickerScreen.tsx');
const editProfile = read('./EditProfileScreen.tsx');
const settings = read('./SettingsScreen.tsx');
const filters = read('../components/FiltersSheet.tsx');
const screenHeader = read('../components/ScreenHeader.tsx');
const tracking = read('./OrderTrackingScreen.tsx');
const orders = read('./OrdersScreen.tsx');

describe('remaining buyer screen localization', () => {
  it('localizes Category Grid search, empty filters, counts and actions', () => {
    expect(category).toContain("t('category.title')");
    expect(category).toContain("t('category.searchProducts')");
    expect(category).toContain("t('category.emptyFilterTitle')");
    expect(category).toContain("t('category.emptyFilterBody')");
    expect(category).toContain("t('category.clearFilters')");
    expect(category).toContain("t('search.sortAndFilter')");
  });

  it('localizes order success confirmation and its next actions', () => {
    expect(success).toContain("t('orderSuccess.title')");
    expect(success).toContain("t('orderSuccess.arriving')");
    expect(success).toContain("t('orderSuccess.confirming')");
    expect(success).toContain("t('orderSuccess.track')");
    expect(success).toContain("t('orderSuccess.continue')");
  });

  it('localizes address and profile recovery copy and accessibility labels', () => {
    expect(address).toContain("t('addr.locationUnavailable')");
    expect(address).toContain("t('addr.selectionFailed')");
    expect(address).toContain("t('addr.removeA11y')");
    expect(editProfile).toContain("t('edit.invalidEmail')");
    expect(editProfile).toContain("t('edit.profileUpdated')");
    expect(editProfile).toContain("t('edit.nameA11y')");
  });

  it('keeps stable automation IDs and localized settings hints', () => {
    expect(settings).toContain('testID={`settings-appearance-${opt.mode}`}');
    expect(settings).toContain('testID={`settings-language-${id}`}');
    expect(settings).toContain("t('settings.languageSuffix')");
    expect(settings).toContain("t('settings.notificationChannelsQuietHours')");
  });

  it('localizes the shared filter sheet and shared back control', () => {
    expect(filters).toContain("t('filters.sortBy')");
    expect(filters).toContain("t('filters.priceLowHigh')");
    expect(filters).toContain("t('filters.apply')");
    expect(screenHeader).toContain("t('detail.back')");
  });

  it('localizes rider distance, return references and event timestamps', () => {
    expect(tracking).toContain("t('tracking.distanceAway')");
    expect(orders).toContain("t('orders.returnReference')");
    expect(orders).toContain("locale === 'en' ? 'en-IN' : 'hi-IN'");
  });
});
