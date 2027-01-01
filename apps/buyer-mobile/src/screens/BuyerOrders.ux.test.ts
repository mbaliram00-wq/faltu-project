// @vitest-environment node
// Source-contract checks for orders, order detail, tracking and shared dialog UX.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const orders = read('./OrdersScreen.tsx');
const detail = read('./OrderDetailScreen.tsx');
const tracking = read('./OrderTrackingScreen.tsx');
const dialog = read('../components/DialogModal.tsx');
const riderMap = read('../components/RiderMap.native.tsx');

describe('orders list recovery and accessibility', () => {
  it('shows a loading skeleton, retryable load failure and inline refresh failure', () => {
    expect(orders).toContain("loading ? (");
    expect(orders).toContain("title={t('aux.loadFailed')}");
    expect(orders).toContain("body={t('aux.loadFailedBody')}");
    expect(orders).toContain("t('profile.ordersRefreshFailed')");
    expect(orders).toContain("accessibilityLabel={t('tracking.retry')}");
  });

  it('uses an accessible return reason dialog with busy guard instead of Alert', () => {
    expect(orders).not.toContain('Alert');
    expect(orders).toContain('setReturnTarget(id)');
    expect(orders).toContain("visible={returnTarget !== null}");
    expect(orders).toContain('loading={returnBusy}');
    expect(orders).toContain('stacked');
    expect(orders).toContain('return-reason-');
    expect(orders).toContain('if (returnBusy) return;');
  });

  it('guards tip, rating and reorder actions and hides tracking for terminal orders', () => {
    expect(orders).toContain("if (ratingBusy) return;");
    expect(orders).toContain("if (tipBusy) return;");
    expect(orders).toContain('disabled={ratingBusy === id}');
    expect(orders).toContain('disabled={tipBusy === id}');
    expect(orders).toContain('disabled={reorderBusy === id}');
    expect(orders).toContain('!TERMINAL_ORDER_STATUSES.has(status)');
  });

  it('localizes order cards, dates, counts and item modifiers', () => {
    expect(orders).toContain("formatOrderTimestamp(order.createdAt, locale)");
    expect(orders).toContain("t('orders.cardA11y')");
    expect(orders).toContain("t(n === 1 ? 'orders.itemOne' : 'orders.itemCount')");
    expect(orders).toContain("t('orders.returnStatus')");
    expect(orders).toContain('formatCustomizations(it.customizations)');
    expect(orders).not.toContain("'item'");
  });
});

describe('order detail recovery and actions', () => {
  it('keeps localized header and distinct retry/not-found empty states', () => {
    expect(detail).not.toContain('title="Order"');
    expect(detail).toContain("title={t('aux.loadFailed')}");
    expect(detail).toContain("body={t('aux.loadFailedBody')}");
    expect(detail).not.toContain('<EmptyStateView kind="offline" onCTA=');
    expect(detail).toContain("title={t('orderDetail.notFoundTitle')}");
    expect(detail).toContain("body={t('orderDetail.notFoundBody')}");
  });

  it('shows full item names and customizations without truncation or dead rider code', () => {
    expect(detail).not.toContain('.slice(0, 40)');
    expect(detail).toContain('formatCustomizations(it.customizations)');
    expect(detail).not.toContain('loadRider');
    expect(detail).not.toContain('riderLocation');
    expect(detail).not.toContain('requestReturn');
    expect(detail).toContain("navigate('returns', { orderId })");
  });

  it('localizes star labels, supports rating comments and guards mutating actions', () => {
    expect(detail).not.toContain('Alert');
    expect(detail).toContain("t(s === 1 ? 'orders.starOne' : 'orders.star')");
    expect(detail).toContain("placeholder={t('orders.commentPlaceholder')}");
    expect(detail).toContain("accessibilityLabel={t('orders.ratingComment')}");
    expect(detail).toContain('if (ratingBusy) return;');
    expect(detail).toContain('if (tipBusy) return;');
    expect(detail).toContain('if (cancelBusy) return;');
    expect(detail).toContain('loading={cancelBusy}');
  });
});

describe('tracking and shared dialog accessibility', () => {
  it('announces tracking status, labels proof photo and exposes map semantics', () => {
    expect(tracking).not.toContain('Alert');
    expect(tracking).toContain('accessibilityLiveRegion="polite"');
    expect(tracking).toContain('testID="tracking-headline"');
    expect(tracking).toContain("accessibilityLabel={t('tracking.proofPhotoLabel')}");
    expect(tracking).toContain('accessibilityRole="image"');
    expect(riderMap).toContain('accessible');
    expect(riderMap).toContain('accessibilityRole="image"');
  });

  it('uses an accessible busy-guarded cancel dialog', () => {
    expect(tracking).toContain('<DialogModal');
    expect(tracking).toContain('loading={cancelBusy}');
    expect(tracking).toContain('onPress={() => setCancelVisible(true)}');
    expect(tracking).toContain('if (cancelBusy) return;');
  });

  it('dialog respects reduced motion, focus and alert semantics', () => {
    expect(dialog).toContain("import { useReducedMotion } from '../hooks/useReducedMotion';");
    expect(dialog).toContain("animationType={reduceMotion ? 'none' : 'fade'}");
    expect(dialog).toContain('onShow={focusTitle}');
    expect(dialog).toContain('AccessibilityInfo.setAccessibilityFocus(node)');
    expect(dialog).toContain('accessibilityRole="alert"');
    expect(dialog).toContain('accessibilityViewIsModal');
    expect(dialog).toContain('stacked && styles.actionsStacked');
  });
});
