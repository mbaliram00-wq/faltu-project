// @vitest-environment node
// Source contracts; device interaction and native layout need separate acceptance.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./screens.tsx', import.meta.url), 'utf8');
const home = source.slice(source.indexOf('export function HomeScreen'), source.indexOf('export function OffersScreen'));
const offers = source.slice(source.indexOf('export function OffersScreen'), source.indexOf('function DeliveryProofSheet'));
const delivery = source.slice(source.indexOf('export function ActiveDeliveryScreen'), source.indexOf('export function EarningsScreen'));

describe('rider operational presentation', () => {
  it('shows a pending rather than confirmed availability label and indicator while a toggle is running', () => {
    expect(home).toContain("const availabilityUpdating = data.pendingAction === 'availability'");
    expect(home).toContain("i18n('home.availabilityUpdating')");
    expect(home).toContain('backgroundColor: availabilityUpdating ? t.colors.statusWarning');
    expect(home).toContain("loading={data.pendingAction === 'availability'}");
  });

  it('distinguishes loading and retryable errors from the normal empty offer list', () => {
    expect(offers).toContain('const loadingOffers = data.refreshing || availabilityUpdating || data.offersReadState === \'unknown\';');
    expect(offers).toContain('data.offers.length === 0 && loadingOffers');
    expect(offers).toContain('data.offers.length === 0 && refreshFailed');
    expect(offers).toContain("i18n('offers.unconfirmed')");
    expect(offers).toContain("data.offersReadState === 'unavailable'");
    expect(offers).toContain('refreshFailed && data.offers.length > 0');
    expect(offers).toContain('onRetry={globalRetry ? () => void data.refresh() : undefined}');
  });

  it('labels missing order value without inventing a zero amount and keeps offer expiry guards', () => {
    expect(offers).toContain("i18n('offers.orderValueUnknown')");
    expect(offers).toContain("disabled={!offersActionable || seconds === 0 || state !== 'NEW'}");
    expect(offers).toContain('Math.min(1, Math.max(0, seconds * 1000) / ttlMs)');
    expect(offers).toContain('data.acceptOffer(o.orderId)');
    expect(offers).toContain('data.declineOffer(o.orderId)');
  });

  it('handles external navigation launch failure with an accessible retry label', () => {
    expect(delivery).toContain('await Linking.openURL(navUrl)');
    expect(delivery).toContain('catch { setMapsFailed(true); }');
    expect(delivery).toContain("i18n(mapsFailed ? 'deliver.mapsRetry' : 'deliver.openMaps')");
    expect(delivery).toContain("i18n('deliver.mapsFailed')");
    expect(delivery).toContain("i18n('deliver.noPickupLocation')");
  });
});
