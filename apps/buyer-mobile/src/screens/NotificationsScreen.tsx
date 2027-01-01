/**
 * NotificationsScreen — chronological list of push/SMS/email notifications.
 * Scoped to buyer via JWT. Uses the bounded inbox request (20 notifications).
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { normalizeError } from '../errors/normalizeError';
import { SkeletonView } from '../components/SkeletonView';
import { EmptyStateView } from '../components/EmptyStateView';
import { ScreenHeader } from '../components/ScreenHeader';
import { maxContentWidth } from '../theme/adaptive';
import { localizedStatusLabel } from '../utils/statusLabel';
import type { Notification } from '@faltu/api-client';
import { useLocale } from '../i18n/LocaleProvider';

const ICON_MAP: Record<string, keyof typeof Feather.glyphMap> = {
  order: 'package',
  promo: 'tag',
  payment: 'credit-card',
  default: 'bell',
};

// ponytail: server composes raw enums ("Order PAYMENT_CONFIRMED") — humanize display only, data/ids stay raw.
const humanize = (s: string, t: (key: string) => string) => s.replace(/\b[A-Z][A-Z0-9_]{2,}\b/g, (m) => localizedStatusLabel(m, t));

export function NotificationsScreen() {
  const { token } = useAuth();
  const [scope, setScope] = useState({ token, revision: 0 });
  if (scope.token !== token) {
    setScope({ token, revision: scope.revision + 1 });
    return null;
  }
  return <NotificationsContent key={scope.revision} signedIn={Boolean(token)} />;
}

function NotificationsContent({ signedIn }: { signedIn: boolean }) {
  const { colors, radius, space } = useTheme();
  const { t, locale } = useLocale();
  const navigation = useNavigation();
  const { loadInbox } = useBuyerApi();
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const load = useCallback(async (refresh = false) => {
    const id = ++requestId.current;
    setError('');
    if (!signedIn) {
      setItems([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setLoading(!refresh);
    setRefreshing(refresh);
    try {
      const res = await loadInbox();
      if (id !== requestId.current) return;
      setItems(Array.isArray(res) ? res : []);
    } catch (e) {
      if (id !== requestId.current) return;
      setError(errorMessage(e));
      // Only transient failures may keep last-confirmed rows in this scope.
      // HTTP authorization/other permanent failures must clear private data.
      const status = typeof e === 'object' && e !== null && 'status' in e && typeof e.status === 'number'
        ? e.status : undefined;
      const retryable = status === undefined ? normalizeError(e).retryable
        : status === 408 || status === 429 || (status >= 500 && status < 600);
      if (!retryable) setItems([]);
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [loadInbox, signedIn]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [load]));

  const onRefresh = useCallback(() => { void load(true); }, [load]);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const renderItem = useCallback(({ item }: { item: Notification }) => {
    const kind = (item.data as Record<string, unknown>)?.kind as string | undefined;
    const icon = ICON_MAP[kind ?? ''] ?? ICON_MAP.default;
    const unread = !item.read;
    const orderId = item.data?.orderId ?? item.data?.order_id;
    const isPromo = item.type === 'promo' || kind === 'promo';
    const canOpen = Boolean(orderId) || isPromo;
    const open = () => {
      if (orderId) {
        (navigation as any).navigate('orders', { screen: 'orderTracking', params: { orderId: String(orderId) } });
        return;
      }
      if (isPromo) (navigation as any).navigate('offers');
    };
    const label = `${unread ? t('notifications.unread') + '. ' : ''}${humanize(item.title, t)}. ${item.body ? humanize(item.body, t) : ''}`;
    const rowStyle = [styles.item, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, padding: space.sm }];
    const content = (
      <>
        <View style={[styles.iconWrap, { backgroundColor: colors.accentSoft }]} importantForAccessibility="no">
          <Feather name={icon} size={18} color={colors.textSecondary} importantForAccessibility="no" />
        </View>
        <View style={styles.itemBody}>
          <Text style={[type.label, { color: colors.text }]}>{humanize(item.title, t)}</Text>
          {item.body ? <Text style={[type.body, { color: colors.textMuted, marginTop: 2 }]}>{humanize(item.body, t)}</Text> : null}
          <Text style={[type.caption, { color: colors.textMuted, marginTop: 4 }]}>
            {new Date(item.createdAt).toLocaleString(locale === 'en' ? 'en-IN' : 'hi-IN', { dateStyle: 'medium', timeStyle: 'short' })}
          </Text>
        </View>
        {unread ? <View style={[styles.unreadDot, { backgroundColor: colors.accent }]} importantForAccessibility="no" /> : null}
        {canOpen ? <Feather name="chevron-right" size={18} color={colors.textMuted} importantForAccessibility="no" /> : null}
      </>
    );
    return canOpen ? (
      <TouchableOpacity style={rowStyle} onPress={open} accessibilityRole="button" accessibilityLabel={label}>
        {content}
      </TouchableOpacity>
    ) : (
      <View style={rowStyle} accessible accessibilityRole="text" accessibilityLabel={label}>
        {content}
      </View>
    );
  }, [colors, radius, space, navigation, locale, t, styles]);

  const header = <ScreenHeader title={t('notifications.title')} onBack={() => navigation.goBack()} />;

  return (
    <View style={styles.root}>
      {header}
      {error && items.length > 0 ? (
        <View style={{ padding: space.sm, marginBottom: space.xs, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface }}>
          <Text style={[type.label, { color: colors.text }]} accessibilityRole="alert" accessibilityLiveRegion="polite">{t('aux.loadFailed')}</Text>
          <Text style={[type.body, { color: colors.textMuted }]}>{t('aux.loadFailedBody')}</Text>
          <TouchableOpacity onPress={onRefresh} accessibilityRole="button" accessibilityLabel={t('notifications.retry')} style={{ minHeight: MIN_TAP_TARGET, justifyContent: 'center' }}>
            <Text style={[type.label, { color: colors.text }]}>{t('notifications.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <FlatList
        style={{ flex: 1 }}
        data={items}
        keyExtractor={(item: Notification) => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={{ flexGrow: 1, gap: space.xs, paddingBottom: space.xl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        accessibilityRole="list"
        ListEmptyComponent={
          !signedIn ? <EmptyStateView kind="notifications" title={t('aux.signInTitle')} body={t('aux.signInBody')} ctaLabel={t('notifications.browse')} onCTA={() => (navigation as any).navigate('home')} /> :
          error ? <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} ctaLabel={t('notifications.retry')} onCTA={onRefresh} /> : loading || refreshing ? (
            <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.5, heightPx: 20 }, { kind: 'image', widthRatio: 1, heightPx: 80 }, { kind: 'image', widthRatio: 1, heightPx: 80 }]} />
          ) : (
            <EmptyStateView kind="notifications" title={t('notifications.emptyTitle')} body={t('notifications.emptyBody')} ctaLabel={t('notifications.browse')} onCTA={() => (navigation as any).navigate('home')} />
          )
        }
      />
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    item: { minHeight: MIN_TAP_TARGET, flexDirection: 'row', gap: 12, alignItems: 'flex-start', borderWidth: StyleSheet.hairlineWidth },
    iconWrap: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    unreadDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
    itemBody: { flex: 1 },
  });
}
