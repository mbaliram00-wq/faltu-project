/**
 * ProfileScreen — account command center.
 *
 * Identity hero, active-order tracker, then grouped rows built from the same
 * SettingsRow/SettingsGroup vocabulary SettingsScreen uses, so both screens
 * share one visual language (tinted icon chip · label · value · chevron) and
 * one accessibility contract. Child screens own their own forms.
 */
import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import type { AuthUser } from '@faltu/api-client';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { AppButton } from '../components/AppButton';
import { DialogModal } from '../components/DialogModal';
import { toast } from '../components/ToastContainer';
import { SettingsRow, SettingsGroup } from '../components/SettingsRow';
import { StatusPill } from '../components/StatusPill';
import { useOrders } from '../state/OrdersContext';
import { logEvent } from '../observability/logger';
import { useLocale } from '../i18n/LocaleProvider';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { useFavorites } from '../state/FavoritesContext';
import { useInbox } from '../state/InboxProvider';
import { maxContentWidth } from '../theme/adaptive';
import { localizedStatusLabel } from '../utils/statusLabel';
// ponytail: package.json version is the release source — no expo-constants dep for one string.
import pkg from '../../package.json';
// Store links come from the real Android package / web domain declared in app.config.ts.
import appConfig from '../../app.config';

const DONE = new Set(['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'REJECTED']);

const ANDROID_PKG = appConfig.expo.android.package;
// Web domain the Android intent filters already claim (app.json) — the share link, not a guess.
const SHARE_URL = 'https://faltu.com';

const PROFILE_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'avatar', widthRatio: 0.15, heightPx: 64 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
  { kind: 'text', widthRatio: 0.4, heightPx: 16 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
];

interface DeliveryPin { label?: string }

export function ProfileScreen() {
  const { token, loading: authLoading } = useSecureAuth();
  const [session, setSession] = useState({ token, generation: 0 });
  if (session.token !== token) {
    setSession({ token, generation: session.generation + 1 });
    return null;
  }
  if (!token || authLoading) return null;
  return <ProfileContent key={session.generation} />;
}

function ProfileContent() {
  const { colors, radius, space, appearance } = useTheme();
  const { t, locale } = useLocale();
  const { unreadCount } = useInbox();
  const { favorites } = useFavorites();
  const navigation = useNavigation();
  const { clearToken } = useSecureAuth();
  const { orders, load: loadOrders, loading: ordersLoading, hasMore: ordersHasMore, error: ordersError } = useOrders();
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [me, setMe] = useState<AuthUser | null>(null);
  const [addresses, setAddresses] = useState<DeliveryPin[]>([]);
  const [addressesLoaded, setAddressesLoaded] = useState(false);
  const [addressLoading, setAddressLoading] = useState(false);
  const [addressError, setAddressError] = useState('');
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const api = useBuyerApi();
  const booted = useRef(false);
  const profileRequestRef = useRef(0);
  const addressRequestRef = useRef(0);

  const loadAddresses = useCallback(async () => {
    const requestId = ++addressRequestRef.current;
    setAddressLoading(true);
    setAddressError('');
    try {
      const result = await api.listDeliveryPins();
      if (requestId !== addressRequestRef.current) return;
      setAddresses(result.items ?? []);
      setAddressesLoaded(true);
    } catch (e) {
      if (requestId === addressRequestRef.current) setAddressError(errorMessage(e));
    } finally {
      if (requestId === addressRequestRef.current) setAddressLoading(false);
    }
  }, [api]);

  const loadProfile = useCallback(async () => {
    const requestId = ++profileRequestRef.current;
    if (!booted.current) setLoading(true);
    const [meResult] = await Promise.allSettled([api.me(), loadAddresses()] as const);
    if (requestId !== profileRequestRef.current) return;
    if (meResult.status === 'fulfilled') {
      setMe(meResult.value);
      setStatus('');
      booted.current = true;
    } else {
      setStatus(errorMessage(meResult.reason));
    }
    setLoading(false);
  }, [api, loadAddresses]);

  useFocusEffect(
    useCallback(() => {
      logEvent('profile_viewed', {});
      void loadProfile();
      // ponytail: profile shows latest order status; only fetch when Orders screen hasn't yet.
      if (orders.length === 0 && !ordersError) void loadOrders();
      return () => {
        profileRequestRef.current += 1;
        addressRequestRef.current += 1;
      };
    }, [loadProfile, orders.length, loadOrders, ordersError]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.allSettled([loadProfile(), loadOrders()]).finally(() => setRefreshing(false));
  }, [loadProfile, loadOrders]);

  const handleLogout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    // Revoke server-side so a lost device doesn't keep the session live until
    // token expiry; the JWT carries no session id, so logout revokes every
    // still-live session of the account. Failures are not fatal — the local
    // token is dropped either way.
    try {
      const sessions = await api.listSessions().catch(() => []);
      await Promise.allSettled(
        sessions.filter((s) => !s.revoked).map((s) => api.revokeSession(s.sessionId)),
      );
    } catch {
      /* best-effort */
    } finally {
      await clearToken();
      setLoggingOut(false);
      setLogoutOpen(false);
    }
  }, [api, clearToken, loggingOut]);

  const onReportIssue = useCallback(() => {
    const subject = encodeURIComponent('Faltu app issue');
    void Linking.openURL(`mailto:help@faltu.app?subject=${subject}`).catch(() =>
      toast('error', t('profile.reportFailed')),
    );
  }, [t]);

  const onShare = useCallback(() => {
    void Share.share({ message: `${t('profile.shareMessage')} ${SHARE_URL}` }).catch(() => {
      /* share sheet dismissed — not an error */
    });
  }, [t]);

  const onRate = useCallback(async () => {
    // Android deep-links straight to the listing; iOS has no store id in
    // app.json yet, so it reports honestly instead of opening a dead URL.
    if (Platform.OS !== 'android') {
      toast('info', t('profile.rateUnavailable'));
      return;
    }
    try {
      await Linking.openURL(`market://details?id=${ANDROID_PKG}`);
    } catch {
      try {
        await Linking.openURL(`https://play.google.com/store/apps/details?id=${ANDROID_PKG}`);
      } catch {
        toast('info', t('profile.rateUnavailable'));
      }
    }
  }, [t]);

  const styles = useMemo(() => makeStyles(colors, radius, space), [colors, radius, space]);
  const bottomPad = useBottomChrome(false);
  const name = typeof me?.name === 'string' ? me.name.trim() : '';
  const displayName = name || t('profile.addName');
  const active = orders.find((o) => !DONE.has(String(o.status)));
  const activeName = active?.items?.find((i) => i.name)?.name ?? null;
  const activeStatus = active ? localizedStatusLabel(String(active.status), t) : '';
  const addressValue = !addressesLoaded
    ? addressLoading ? t('profile.loading') : t('profile.unavailable')
    : addresses.length > 1
      ? `${addresses[0]?.label ?? ''} +${addresses.length - 1}`.trim()
      : (addresses[0]?.label ?? t('profile.addPin'));
  const orderCountValue = ordersLoading && orders.length === 0
    ? t('profile.loading')
    : ordersError && orders.length === 0
      ? t('profile.unavailable')
      : `${orders.length}${ordersHasMore ? '+' : ''}`;
  const addressCountValue = addressesLoaded ? String(addresses.length) : t('profile.unavailable');

  const go = (to: string, focus?: string) => {
    (navigation as any).navigate(to, to === 'settings' ? { focus: focus ?? null } : undefined);
  };

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad + MIN_TAP_TARGET }}
    >
      <Text style={styles.title} accessibilityRole="header">
        {t('profile.title')}
      </Text>
      {status ? (
        <Text
          style={[type.caption, styles.status, { color: colors.statusError }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {status}
        </Text>
      ) : null}

      {me ? (
        <TouchableOpacity
          style={[styles.card, { borderColor: colors.border, borderRadius: radius.md, padding: space.sm }]}
          accessibilityRole="button"
          accessibilityLabel={`${displayName}. ${t('profile.editHint')}`}
          onPress={() => go('editProfile')}
          testID="profile-edit"
        >
          <View
            style={styles.avatar}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Text style={styles.avatarText}>{name ? name.charAt(0).toUpperCase() : '?'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.section, { color: colors.text }]}>
              {displayName}
            </Text>
            {me.phone ? (
              <Text style={styles.muted}>
                {me.phone}
              </Text>
            ) : null}
            {me.email ? (
              <Text style={styles.muted}>
                {me.email}
              </Text>
            ) : null}
          </View>
          <View style={[styles.editPill, { backgroundColor: colors.accentPale }]}>
            <Text style={[type.label, { color: colors.accentDeep }]}>{t('profile.edit')}</Text>
          </View>
        </TouchableOpacity>
      ) : loading ? (
        <SkeletonView blocks={PROFILE_SKELETON_BLOCKS} />
      ) : (
        <AppButton title={t('profile.retry')} onPress={() => void loadProfile()} />
      )}

      <View style={styles.statsRow}>
        {[
          { label: t('profile.orders'), value: orderCountValue, to: 'orders', testID: 'profile-stat-orders' },
          { label: t('profile.favourites'), value: String(favorites.size), to: 'favorites', testID: 'profile-stat-favourites' },
          { label: t('profile.addresses'), value: addressCountValue, to: 'addressPicker', testID: 'profile-stat-addresses' },
        ].map((s) => (
          <TouchableOpacity
            key={s.to}
            style={[styles.stat, { borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface }]}
            accessibilityRole="button"
            accessibilityLabel={`${s.label}, ${s.value}`}
            onPress={() => go(s.to)}
            testID={s.testID}
          >
            <Text style={[type.bodyStrong, { color: colors.text }]} numberOfLines={1}>{s.value}</Text>
            <Text style={styles.muted}>{s.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {ordersError ? (
        <View style={[styles.inlineNotice, { borderColor: colors.border, backgroundColor: colors.surface }]} testID="profile-orders-load-error" accessibilityRole="alert">
          <Text style={[type.caption, styles.noticeText, { color: colors.textMuted }]}>
            {orders.length > 0 ? t('profile.ordersRefreshFailed') : t('profile.ordersLoadFailed')}
          </Text>
          <TouchableOpacity
            onPress={() => void loadOrders()}
            disabled={ordersLoading}
            testID="profile-orders-retry"
            accessibilityRole="button"
            accessibilityLabel={t('profile.retryOrders')}
            accessibilityState={{ disabled: ordersLoading }}
            style={styles.noticeAction}
          >
            <Text style={[type.label, { color: colors.accent }]}>{t('profile.retryOrders')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {addressError ? (
        <View style={[styles.inlineNotice, { borderColor: colors.border, backgroundColor: colors.surface }]} testID="profile-addresses-load-error" accessibilityRole="alert">
          <Text style={[type.caption, styles.noticeText, { color: colors.textMuted }]}>
            {addressesLoaded ? t('profile.addressesRefreshFailed') : t('profile.addressesLoadFailed')}
          </Text>
          <TouchableOpacity
            onPress={() => void loadAddresses()}
            disabled={addressLoading}
            testID="profile-addresses-retry"
            accessibilityRole="button"
            accessibilityLabel={t('profile.retryAddresses')}
            accessibilityState={{ disabled: addressLoading }}
            style={styles.noticeAction}
          >
            <Text style={[type.label, { color: colors.accent }]}>{t('profile.retryAddresses')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {active ? (
        <TouchableOpacity
          style={[styles.card, { borderColor: colors.border, borderRadius: radius.md, padding: space.sm, marginTop: 8 }]}
          onPress={() =>
            (navigation as any).navigate('orders', { screen: 'orderTracking', params: { orderId: active.id } })
          }
          accessibilityRole="button"
          accessibilityLabel={
            activeName ? `${activeName}, ${activeStatus}. ${t('profile.track')}` : `${activeStatus}. ${t('profile.track')}`
          }
          testID="profile-active-order"
        >
          <View style={[styles.rowIcon, { backgroundColor: colors.accentPale }]}>
            <Feather name="package" size={18} color={colors.accentDeep} accessibilityElementsHidden  importantForAccessibility="no" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]} numberOfLines={1}>
              {activeName ?? activeStatus}
            </Text>
            {activeName ? (
              <View style={{ marginTop: 4, alignSelf: 'flex-start' }}>
                <StatusPill status={String(active.status)} />
              </View>
            ) : null}
          </View>
          <Text style={[type.label, { color: colors.accent }]}>{t('profile.track')}</Text>
        </TouchableOpacity>
      ) : null}

      <Text style={styles.section} accessibilityRole="header">
        {t('profile.account')}
      </Text>
      <SettingsGroup>
        <SettingsRow
          icon="help-circle"
          title={t('profile.help')}
          interaction="navigation"
          onPress={() => go('help')}
          hint={t('profile.helpHint')}
          testID="profile-help"
        />
        <SettingsRow
          icon="clipboard"
          title={t('profile.orders')}
          value={orders[0] ? localizedStatusLabel(String(orders[0].status), t) : undefined}
          interaction="navigation"
          onPress={() => go('orders')}
          hint={t('profile.ordersHint')}
          testID="profile-orders"
        />
        <SettingsRow
          icon="heart"
          title={t('profile.favourites')}
          value={favorites.size > 0 ? `${favorites.size} ${t('profile.saved')}` : undefined}
          interaction="navigation"
          onPress={() => go('favorites')}
          hint={t('profile.favouritesHint')}
          testID="profile-favourites"
        />
        <SettingsRow
          icon="map-pin"
          title={t('profile.addresses')}
          value={addressValue}
          interaction="navigation"
          onPress={() => go('addressPicker')}
          hint={t('profile.addressesHint')}
          testID="profile-addresses"
        />
        <SettingsRow
          icon="tag"
          title={t('profile.offers')}
          interaction="navigation"
          onPress={() => go('offers')}
          hint={t('profile.offersHint')}
          testID="profile-offers"
        />
        <SettingsRow
          icon="rotate-ccw"
          title={t('profile.returns')}
          interaction="navigation"
          onPress={() => go('returns')}
          hint={t('profile.returnsHint')}
          testID="profile-returns"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">
        {t('profile.preferences')}
      </Text>
      <SettingsGroup>
        <SettingsRow
          icon="bell"
          title={t('profile.inbox')}
          value={unreadCount > 0 ? `${unreadCount} ${t('profile.unread')}` : undefined}
          interaction="navigation"
          onPress={() => go('notifications')}
          hint={t('profile.notificationsHint')}
          testID="profile-notifications"
        />
        <SettingsRow
          icon="sliders"
          title={t('profile.notifSettings')}
          interaction="navigation"
          onPress={() => go('notificationSettings')}
          hint={t('profile.notifSettingsHint')}
          testID="profile-notif-settings"
        />
        <SettingsRow
          icon="sun"
          title={t('settings.appearance')}
          value={t(appearance === 'system' ? 'settings.themeSystem' : appearance === 'light' ? 'settings.themeLight' : 'settings.themeDark')}
          interaction="navigation"
          onPress={() => go('settings', 'appearance')}
          hint={t('profile.appearanceHint')}
          testID="profile-appearance"
        />
        <SettingsRow
          icon="type"
          title={t('settings.language')}
          value={locale === 'en' ? 'English' : locale === 'hi' ? 'हिन्दी' : 'भोजपुरी'}
          interaction="navigation"
          onPress={() => go('settings', 'language')}
          hint={t('profile.languageHint')}
          testID="profile-language"
        />
        <SettingsRow
          icon="settings"
          title={t('profile.settings')}
          interaction="navigation"
          onPress={() => go('settings')}
          hint={t('profile.settingsHint')}
          testID="profile-settings"
        />
        <SettingsRow
          icon="shield"
          title={t('settings.privacyRow')}
          interaction="navigation"
          onPress={() => go('privacy')}
          hint={t('profile.privacyHint')}
          testID="profile-privacy"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">
        {t('profile.support')}
      </Text>
      <SettingsGroup>
        <SettingsRow
          icon="mail"
          title={t('profile.report')}
          interaction="action"
          onPress={onReportIssue}
          hint={t('profile.reportHint')}
          testID="profile-report"
        />
        <SettingsRow
          icon="star"
          title={t('profile.rate')}
          interaction="action"
          onPress={() => void onRate()}
          hint={t('profile.rateHint')}
          testID="profile-rate"
        />
        <SettingsRow
          icon="share-2"
          title={t('profile.share')}
          interaction="action"
          onPress={onShare}
          hint={t('profile.shareHint')}
          testID="profile-share"
        />
      </SettingsGroup>

      <SettingsGroup>
        <SettingsRow
          icon="log-out"
          title={t('profile.logout')}
          interaction="action"
          destructive
          onPress={() => setLogoutOpen(true)}
          hint={t('profile.logoutHint')}
          testID="profile-logout"
        />
      </SettingsGroup>

      <Text style={styles.version} accessibilityRole="text">
        {`Faltu v${pkg.version}`}
      </Text>

      <DialogModal
        visible={logoutOpen}
        title={t('profile.logoutTitle')}
        body={t('profile.logoutBody')}
        loading={loggingOut}
        onClose={() => setLogoutOpen(false)}
        actions={[
          { label: t('profile.stay'), kind: 'secondary', onPress: () => undefined },
          { label: t('profile.logout'), kind: 'destructive', onPress: handleLogout },
        ]}
      />
    </ScrollView>
  );
}

function makeStyles(
  colors: ReturnType<typeof useTheme>['colors'],
  radius: ReturnType<typeof useTheme>['radius'],
  space: ReturnType<typeof useTheme>['space'],
) {
  return StyleSheet.create({
    root: {
      flex: 1,
      padding: 16,
      backgroundColor: colors.bgRaised,
      maxWidth: maxContentWidth(),
      alignSelf: 'center',
      width: '100%',
    },
    title: { ...type.title, color: colors.text, marginBottom: 8 },
    muted: { color: colors.textMuted, fontSize: 13 },
    status: { marginTop: 4, marginBottom: 8 },
    section: { ...type.caption, color: colors.textMuted, marginTop: 14, marginBottom: 6, fontWeight: '700' },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 10,
      borderWidth: StyleSheet.hairlineWidth,
      backgroundColor: colors.surface,
    },
    avatar: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { color: colors.textOnAccentPrimary, fontSize: 20, fontWeight: '700' },
    editPill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
    rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    statsRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
    inlineNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: radius.md,
      paddingHorizontal: space.sm,
      paddingVertical: 8,
      marginTop: 8,
    },
    noticeText: { flex: 1 }, 
    noticeAction: { minHeight: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 4 },
    stat: { flex: 1, paddingVertical: 12, paddingHorizontal: 4, alignItems: 'center', gap: 2, borderWidth: StyleSheet.hairlineWidth },
    version: {
      ...type.caption,
      color: colors.textMuted,
      textAlign: 'center',
      marginTop: 20,
    },
  });
}
