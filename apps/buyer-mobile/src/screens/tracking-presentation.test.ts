// @vitest-environment node
// Source-contract checks; full tracking journey and native layout require device verification.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const source = read('./OrderTrackingScreen.tsx');
const routes = read('../nav/stacks.tsx');

describe('buyer tracking presentation', () => {
  it('uses the upper bound of an arrival range for overdue feedback', () => {
    expect(source).toContain('const countdownMinutes = etaRange ? (liveEtaMin != null && liveEtaMax != null ? liveEtaMax : tl?.etaMax ?? eta) : eta;');
    expect(source).toContain('anchorCountdown(prev, `${orderId}:${status}:${countdownMinutes}`, countdownMinutes, Date.now())');
    expect(source).toContain('const overdue = showArrivalEstimate && cdSeconds === 0;');
  });

  it('suppresses stale arrival estimates and rider maps when tracking refresh fails', () => {
    expect(source).toContain('const showArrivalEstimate = countdownLive && !error;');
    expect(source).toContain("t('tracking.lastKnownStatus')");
    expect(source).toContain("!error && riderMode === 'map' ? <RiderMap");
    expect(source).toContain('[status, eta, etaRange, showArrivalEstimate, overdue, t]');
  });

  it('shows payment confirmation guidance without a delivery countdown for unpaid orders', () => {
    expect(source).toContain("phase === 'preparing' || phase === 'out_for_delivery'");
    expect(source).toContain('testID="tracking-payment-pending"');
    expect(source).toContain("phase === 'awaiting_payment'");
    expect(source).toContain("t('tracking.paymentPendingNote')");
  });

  it('uses the mounted help route and keeps order details available', () => {
    expect(routes).toContain('name="help" component={HelpScreen}');
    expect(source).toContain("navigate('profile', { screen: 'help' })");
    expect(source).toContain('testID="tracking-help"');
    expect(source).toContain("navigate('orderDetail', { orderId })");
  });

  it('localizes tracking labels, handles map opening failure and keeps retry accessible', () => {
    expect(source).toContain("t('tracking.codDue')");
    expect(source).toContain("t('tracking.rateDelivered')");
    expect(source).toContain("t('tracking.proofAttempt')");
    expect(source).toContain("toast('error', t('tracking.mapUnavailable'))");
    expect(source).toContain('refreshWarningAction: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET');
  });
});
