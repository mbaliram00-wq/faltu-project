/**
 * AlertsScreen — order / delay / cancellation events. Unread first, one tap to
 * clear. Deep-linking to a specific order is backend-blocked (notifications
 * carry no orderId on the wire today).
 */
import { useMemo } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Notification } from '@faltu/api-client';
import { t, type Lang } from '../lib/strings';
import type { KitchenActions, KitchenState } from '../hooks/useKitchen';
import { EmptyState, ErrorState, Pill, SkeletonCard } from '../components/ui';

function when(iso: unknown): string {
  const s = String(iso ?? '');
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function AlertsScreen({
  state,
  actions,
  theme,
  lang,
}: {
  state: KitchenState;
  actions: KitchenActions;
  theme: FaltuTheme;
  lang: Lang;
}) {
  const rows = useMemo(
    () => [...state.alerts].sort((a, b) => Number(a.read) - Number(b.read)),
    [state.alerts],
  );

  if (state.loading.alerts && state.alerts.length === 0) {
    return (
      <View style={styles.wrap}>
        <SkeletonCard theme={theme} />
        <SkeletonCard theme={theme} />
      </View>
    );
  }

  if (state.errors.alerts && state.alerts.length === 0) {
    return (
      <ErrorState
        title={t('updateFailed', lang)}
        body={state.errors.alerts}
        theme={theme}
        lang={lang}
        onRetry={actions.refresh}
      />
    );
  }

  return (
    <FlatList
      data={rows}
      style={styles.list}
      contentContainerStyle={{ paddingBottom: 24 }}
      keyExtractor={(n: Notification) => String(n.id)}
      accessibilityRole="list"
      accessibilityLabel={`Alerts, ${state.unreadCount} unread`}
      ListHeaderComponent={
        state.unreadCount > 0 ? (
          <TouchableOpacity
            style={[styles.markAll, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.sm }]}
            activeOpacity={0.7}
            onPress={actions.markAllRead}
            accessibilityRole="button"
            accessibilityLabel={t('markAllRead', lang)}
          >
            <Feather name="check" size={13} color={theme.colors.text} />
            <Text style={[styles.markAllText, { color: theme.colors.text }]}>{t('markAllRead', lang)}</Text>
          </TouchableOpacity>
        ) : null
      }
      ListEmptyComponent={
        <EmptyState icon="bell" title={t('noAlerts', lang)} body={t('noAlertsSub', lang)} theme={theme} />
      }
      renderItem={({ item }: { item: Notification }) => {
        const unread = !item.read;
        return (
          <TouchableOpacity
            style={[
              styles.row,
              {
                backgroundColor: theme.colors.surface,
                borderColor: unread ? theme.colors.accent : theme.colors.border,
                borderRadius: theme.radius.md,
                padding: theme.space.sm,
              },
            ]}
            activeOpacity={0.7}
            onPress={() => {
              if (unread) actions.markRead(String(item.id));
            }}
            accessibilityRole="button"
            accessibilityLabel={`${unread ? 'Unread. ' : ''}${item.title}. ${item.body}`}
            accessibilityState={{ selected: unread }}
          >
            <View style={styles.headRow}>
              <Text style={[styles.title, { color: theme.colors.text }]} numberOfLines={2}>
                {item.title}
              </Text>
              {unread ? <Pill label="NEW" tone="accent" theme={theme} small /> : null}
            </View>
            <Text style={[styles.body, { color: theme.colors.textSecondary }]} numberOfLines={3}>
              {item.body}
            </Text>
            <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
              {String(item.type)} · {when(item.createdAt)}
            </Text>
          </TouchableOpacity>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  list: { flex: 1 },
  markAll: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderWidth: 1,
    marginBottom: 8,
  },
  markAllText: { fontSize: 13, fontWeight: '600' },
  row: { borderWidth: 1, marginBottom: 8 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'space-between' },
  title: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  body: { fontSize: 13, marginTop: 4, lineHeight: 18 },
  meta: { fontSize: 11, marginTop: 6, fontVariant: ['tabular-nums'] },
});
