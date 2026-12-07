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
const timeline = read('../components/TrackingTimelineView.tsx');
const orders = read('./OrdersScreen.tsx');
const addressPicker = read('./AddressPickerScreen.tsx');
const emptyState = read('../components/EmptyStateView.tsx');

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
    expect(filters).toContain("'filters.priceLowHigh'");
    expect(filters).toContain("t('filters.apply')");
    expect(screenHeader).toContain("t('detail.back')");
  });

  it('announces GPS permission failure and exposes a stable address-picker selector', () => {
    expect(addressPicker).toContain('testID="address-use-gps"');
    expect(addressPicker).toContain("if (!fix) {");
    expect(addressPicker).toContain("toast('error', t('addr.locationUnavailable'))");
  });

  it('exposes locale-independent identifiers for empty address-book recovery', () => {
    expect(emptyState).toContain('testID={`empty-state-${kind}`}');
    expect(emptyState).toContain('testID={`empty-state-title-${kind}`}');
    expect(emptyState).toContain('testID="empty-state-cta"');
  });

  it('localizes rider distance, return references and event timestamps', () => {
    expect(tracking).toContain("t('tracking.distanceAway')");
    expect(orders).toContain("t('orders.returnReference')");
    expect(orders).toContain("navigate('orderTracking', { orderId: id })");
    expect(tracking).toContain('stepTimesFromEvents(tl?.events)');
    expect(tracking).toContain('<TrackingTimelineView timeline={timeline} times={stepTimes} />');
    expect(timeline).toContain("new Date(times[step.id]).toLocaleString(locale === 'en' ? 'en-IN' : 'hi-IN'");
    expect(timeline).toContain("t('tracking.doneAt')");
  });
});
