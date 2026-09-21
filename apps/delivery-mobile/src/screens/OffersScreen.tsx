/**
 * OffersScreen — the dispatch offers waiting on a decision (§7).
 *
 * Every offer carries the server's own expiry, so the countdown is real. An
 * offer that has already expired is shown as expired and cannot be accepted.
 */
import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { DispatchOffer } from '@faltu/api-client';
import type { RiderActions, RiderState } from '../hooks/useRider';
import { orderRef } from '../lib/format';
import { t } from '../lib/strings';
import { OfferCard } from '../components/OfferCard';
import { EmptyState, ErrorState, SectionHeader, SkeletonList } from '../components/ui';

export function OffersScreen({
  state,
  actions,
  theme,
}: {
  state: RiderState;
  actions: RiderActions;
  theme: FaltuTheme;
}) {
  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={2} />
      </View>
    );
  }

  if (state.errors.offers && state.offers.length === 0) {
    return (
      <ErrorState
        title={t('actionFailed')}
        body={state.errors.offers}
        recovery="The offer list could not be loaded. Pull to refresh or retry."
        theme={theme}
        onRetry={() => actions.loadSurface('offers')}
      />
    );
  }

  return (
    <FlatList
      data={state.offers}
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyExtractor={(o: DispatchOffer) => String(o.id)}
      accessibilityRole="list"
      accessibilityLabel={`${t('offers')}, ${state.offers.length}`}
      ListHeaderComponent={<SectionHeader title={t('offers')} count={state.offers.length} theme={theme} />}
      ListEmptyComponent={
        <EmptyState icon="bell" title={t('noOffers')} body={t('noOffersSub')} theme={theme} />
      }
      renderItem={({ item }: { item: DispatchOffer }) => {
        const id = String(item.orderId);
        const order = state.orders.find((o) => String(o.id) === id) ?? null;
        const busy = state.pending.has(orderRef(id)) || state.pending.size > 0;
        return (
          <OfferCard
            offer={item}
            order={order}
            theme={theme}
            busy={busy}
            error={state.actionErrors[orderRef(id)] ?? null}
            onAccept={() =>
              actions.request(
                'ACCEPT_OFFER',
                { label: 'Offer', value: orderRef(id), currentState: 'Offered to you', proposed: 'Yours' },
                () => actions.mutate.acceptOffer(id),
              )
            }
            onDecline={() =>
              actions.request(
                'DECLINE_OFFER',
                { label: 'Offer', value: orderRef(id), currentState: 'Offered to you', proposed: 'Back to dispatch' },
                () => actions.mutate.declineOffer(id),
              )
            }
          />
        );
      }}
      ListFooterComponent={
        state.offers.length > 0 ? (
          <Text style={[styles.footer, { color: theme.colors.textMuted }]}>
            Offers expire on the server. An expired offer cannot be accepted.
          </Text>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  footer: { fontSize: 11, textAlign: 'center', marginTop: 6 },
});
