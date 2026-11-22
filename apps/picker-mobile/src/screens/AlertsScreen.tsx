/**
 * AlertsScreen — the operational notification feed.
 */
import { useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Notification } from '@faltu/api-client';
import type { PickerActions, PickerState } from '../hooks/usePicker';
import { humanizeEnum, t } from '../lib/strings';
import { EmptyState, Pill, SectionHeader, SkeletonList } from '../components/ui';

export function AlertsScreen({ state, actions, theme }: { state: PickerState; actions: PickerActions; theme: FaltuTheme }) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const markRead = async (id?: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await actions.markAlertsRead(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const readButton = (id?: string, title?: string) => (
    <TouchableOpacity
      onPress={() => void markRead(id)}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      accessibilityLabel={id ? `${t('markRead')}: ${title}` : t('markAllRead')}
      style={styles.readButton}
    >
      <Text style={{ color: theme.colors.accent }}>{id ? t('markRead') : t('markAllRead')}</Text>
    </TouchableOpacity>
  );
  const firstLoad = state.connected && state.nothingLoaded && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={4} />
      </View>
    );
  }

  const unread = state.notifications.filter((n) => !n.read).length;

  return (
    <FlatList
      refreshing={state.refreshing}
      onRefresh={() => {
        setError(null);
        actions.refresh();
      }}
      data={state.notifications}
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyExtractor={(n: Notification) => String(n.id)}
      accessibilityRole="list"
      accessibilityLabel={`Alerts, ${unread} unread`}
      ListHeaderComponent={
        <View>
          <SectionHeader title={t('alerts')} count={state.notifications.length} theme={theme}
            right={unread > 0 ? <Pill label={`${unread} unread`} tone="accent" theme={theme} small /> : undefined}
          />
          {state.notifications.length > 0 ? readButton() : null}
          {error || state.errors.alerts ? (
            <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: theme.colors.danger }}>
              {error || state.errors.alerts}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={state.errors.alerts ? null : <EmptyState icon="bell" title={t('noAlerts')} body={t('noAlertsSub')} theme={theme} />}
      renderItem={({ item }: { item: Notification }) => (
        <View
          style={[
            styles.row,
            {
              backgroundColor: theme.colors.surface,
              borderColor: item.read ? theme.colors.border : theme.colors.accent,
              borderRadius: theme.radius.md,
            },
          ]}
          accessibilityLabel={`${item.read ? '' : 'Unread. '}${item.title}. ${item.body}`}
        >
          <View style={styles.main}>
            <View style={styles.titleRow}>
              <Text style={[styles.title, { color: theme.colors.text }]} numberOfLines={2}>
                {String(item.title)}
              </Text>
              {!item.read ? <Pill label="NEW" tone="accent" theme={theme} small /> : null}
            </View>
            <Text style={[styles.body, { color: theme.colors.textSecondary }]} numberOfLines={3}>
              {String(item.body)}
            </Text>
            <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
              {humanizeEnum(String(item.type))} ·{' '}
              {new Date(String(item.createdAt)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
            {!item.read ? readButton(item.id, item.title) : null}
          </View>
          <Feather name="bell" size={16} color={item.read ? theme.colors.textMuted : theme.colors.accent} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderWidth: 1, padding: 10, marginBottom: 8 },
  main: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'space-between' },
  title: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  body: { fontSize: 13, marginTop: 3, lineHeight: 18 },
  meta: { fontSize: 11, marginTop: 5, fontVariant: ['tabular-nums'] },
  readButton: { minHeight: 48, paddingHorizontal: 8, justifyContent: 'center', alignSelf: 'flex-start' },
});
