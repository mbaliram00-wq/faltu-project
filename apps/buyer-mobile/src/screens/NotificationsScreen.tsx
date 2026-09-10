/**
 * NotificationsScreen — chronological list of push/SMS/email notifications.
 * Scoped to buyer via JWT. Non-paginated (API returns full list).
 * Uses theme tokens for every color.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { useBuyerApi } from '../hooks/useBuyerApi';
import { SkeletonView } from '../components/SkeletonView';
import { EmptyStateView } from '../components/EmptyStateView';
import type { Notification } from '@faltu/api-client';

const ICON_MAP: Record<string, keyof typeof Feather.glyphMap> = {
  order: 'package',
  promo: 'tag',
  payment: 'credit-card',
  default: 'bell',
};

export function NotificationsScreen() {
  const { colors } = useTheme();
  const { loadInbox } = useBuyerApi();
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState('');

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      setStatus('');
      loadInbox()
        .then((res) => { setItems(res); if (res.length === 0) setStatus('No notifications yet'); })
        .catch(() => setStatus('Couldn\'t load notifications'))
        .finally(() => setLoading(false));
    }, [loadInbox]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadInbox()
      .then((res) => { setItems(res); if (res.length === 0) setStatus('No notifications yet'); else setStatus(''); })
      .catch(() => setStatus('Couldn\'t load notifications'))
      .finally(() => setRefreshing(false));
  }, [loadInbox]);

  const renderItem = useCallback(({ item }: { item: Notification }) => {
    const kind = (item.data as Record<string, unknown>)?.kind as string | undefined;
    const icon = ICON_MAP[kind ?? ''] ?? ICON_MAP.default;
    return (
      <View style={[styles.item, styles.itemBg]} accessibilityRole="listitem" accessibilityLabel={item.title}>
        <View style={[styles.iconWrap, styles.iconWrapBg]}>
          <Feather name={icon} size={18} color={colors.textSecondary} />
        </View>
        <View style={styles.itemBody}>
          <Text style={[styles.title, styles.titleText]} numberOfLines={2}>{item.title}</Text>
          {item.body ? <Text style={[styles.body, styles.bodyText]} numberOfLines={3}>{item.body}</Text> : null}
          <Text style={[styles.ts, styles.tsText]}>
            {new Date(item.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
          </Text>
        </View>
        {!item.read ? <View style={[styles.unreadDot, { backgroundColor: colors.accent }]} /> : null}
      </View>
    );
  }, [colors]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  if (loading) {
    return (
      <View style={styles.root}>
        <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.5, heightPx: 20 }, { kind: 'image', widthRatio: 1, heightPx: 80 }, { kind: 'image', widthRatio: 1, heightPx: 80 }]} />
      </View>
    );
  }

  if (items.length === 0) {
    return (
      <View style={styles.root}>
        <EmptyStateView kind="orders" />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {status ? <Text style={[styles.status, { color: colors.textMuted }]} accessibilityLiveRegion="polite">{status}</Text> : null}
      <FlatList
        data={items}
        keyExtractor={(item: Notification) => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        accessibilityRole="list"
      />
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised },
    list: { padding: 16 },
    status: { fontSize: 13, textAlign: 'center', paddingVertical: 8 },
    item: { flexDirection: 'row', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, alignItems: 'flex-start' },
    iconWrap: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    title: { fontSize: 14, fontWeight: '600', marginBottom: 2 },
    body: { fontSize: 13, marginBottom: 4 },
    ts: { fontSize: 12 },
    unreadDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
    itemBg: { backgroundColor: colors.surface, borderBottomColor: colors.border },
    iconWrapBg: { backgroundColor: colors.accentSoft },
    itemBody: { flex: 1 },
    titleText: { color: colors.text },
    bodyText: { color: colors.textMuted },
    tsText: { color: colors.textMuted },
  });
}
