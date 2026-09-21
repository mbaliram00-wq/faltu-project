/**
 * AccountScreen — store identity, alerts and support.
 *
 * Support surfaces the context the merchant already has (order reference,
 * outlet) instead of making them re-enter it.
 */
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { PartnerState } from '../hooks/usePartner';
import { shortId } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { DataRow, EmptyState, Pill, SectionHeader, SkeletonList, StatRow } from '../components/ui';

export function AccountScreen({ state, theme }: { state: PartnerState; theme: FaltuTheme }) {
  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={3} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <SectionHeader title={t('storeFacts')} theme={theme} />
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <StatRow label={t('storeName')} value={String(state.store?.name ?? '—')} theme={theme} />
        <StatRow label={t('location')} value={String(state.store?.location ?? '—')} theme={theme} />
        <StatRow label={t('storeId')} value={shortId(state.storeId, 12)} theme={theme} />
        <StatRow label={t('role')} value={String(state.me?.role ?? '—')} theme={theme} />
        <StatRow label={t('userId')} value={shortId(String(state.me?.sub ?? ''), 12)} theme={theme} last />
      </View>

      <SectionHeader title={t('notifications')} count={state.notifications.length} theme={theme} />
      {state.notifications.length === 0 ? (
        <EmptyState icon="bell" title={t('noNotifications')} body={t('noNotificationsSub')} theme={theme} />
      ) : (
        state.notifications.slice(0, 12).map((n) => (
          <DataRow
            key={String(n.id)}
            theme={theme}
            primary={String(n.title)}
            secondary={String(n.body)}
            meta={humanizeEnum(String(n.type))}
            tone={n.read ? undefined : 'accent'}
            right={n.read ? undefined : <Pill label="NEW" tone="accent" theme={theme} small />}
          />
        ))
      )}

      <SectionHeader title={t('support')} theme={theme} />
      <View style={[styles.support, { backgroundColor: theme.colors.statusInfoSurface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <Feather name="life-buoy" size={18} color={theme.colors.statusInfo} />
        <View style={styles.supportText}>
          <Text style={[styles.supportTitle, { color: theme.colors.text }]}>{t('support')}</Text>
          <Text style={[styles.supportBody, { color: theme.colors.textMuted }]}>{t('supportHint')}</Text>
          <Text style={[styles.supportRef, { color: theme.colors.textSecondary }]}>
            {t('storeLabel')}: {state.store?.name ?? '—'} · id {shortId(state.storeId, 8)}
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  card: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 4 },
  support: { flexDirection: 'row', gap: 10, borderWidth: 1, padding: 12 },
  supportText: { flex: 1, minWidth: 0 },
  supportTitle: { fontSize: 14, fontWeight: '700' },
  supportBody: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  supportRef: { fontSize: 11, marginTop: 6, fontVariant: ['tabular-nums'] },
});
