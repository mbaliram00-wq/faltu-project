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
import { formatPaisa } from '../components/PriceText';
import { useOrders } from '../state/OrdersContext';
import { logEvent } from '../observability/logger';
import { useLocale } from '../i18n/LocaleProvider';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { useFavorites } from '../state/FavoritesContext';
import { useInbox } from '../state/InboxProvider';
import { maxContentWidth } from '../theme/adaptive';
import { statusLabel } from '../utils/statusLabel';
// ponytail: package.json version is the release source — no expo-constants dep for one string.
import pkg from '../../package.json';
// Store links come from the real Android package / web domain declared in app.json.
import appJson from '../../app.json';

const DONE = new Set(['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'REJECTED']);

const ANDROID_PKG = appJson.expo.android.package;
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

type DeliveryPin = { label?: string };

export function ProfileScreen() {
  const { colors, radius, space, appearance } = useTheme();
  const { t, locale } = useLocale();
  const { unreadCount } = useInbox();
  const { favorites } = useFavorites();
  const navigation = useNavigation();
  const { clearToken } = useSecureAuth();
  const { orders, load: loadOrders } = useOrders();
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [me, setMe] = useState<AuthUser | null>(null);
  const [addresses, setAddresses] = useState<DeliveryPin[]>([]);
  const [coinsPaisa, setCoinsPaisa] = useState(0);
  const [coinsLoaded, setCoinsLoaded] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);

  const api = useBuyerApi();
  const booted = useRef(false);

  const loadProfile = useCallback(async () => {
    if (!booted.current) setLoading(true);
    try {
      const [meData, r] = await Promise.all([api.me(), api.listDeliveryPins().catch(() => ({ items: [] }))]);
      setMe(meData);
      setAddresses(r.items ?? []);
      setStatus('');
      booted.current = true;
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const loadMembership = useCallback(async () => {
    try {
      const c = await api.getCoins();
      setCoinsPaisa(c.balancePaisa);
      setCoinsLoaded(true);
    } catch {
      /* wallet row still opens, without a balance */
    }
  }, [api]);

  useFocusEffect(
    useCallback(() => {
      logEvent('profile_viewed', {});
      void loadProfile();
      void loadMembership();
      // ponytail: profile shows latest order status; only fetch when Orders screen hasn't yet.
      if (orders.length === 0) void loadOrders();
    }, [loadProfile, loadMembership, orders.length, loadOrders]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([loadProfile(), loadMembership(), loadOrders()]).finally(() => setRefreshing(false));
  }, [loadProfile, loadMembership, loadOrders]);

  const handleLogout = useCallback(async () => {
    setLogoutOpen(false);
    await clearToken();
  }, [clearToken]);

  const onReportIssue = useCallback(() => {
    const subject = encodeURIComponent('Faltu app issue');
    void Linking.openURL(`mailto:help@faltu.app?subject=${subject}`).catch(() =>
      toast('error', t('profile.reportFailed')),
    );
  }, [t]);

  const onShare = useCallback(() => {
    void Share.share({ message: `Faltu — groceries and meals in 10 minutes. ${SHARE_URL}` }).catch(() => {
      /* share sheet dismissed — not an error */
    });
  }, []);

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

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);
  const name = typeof me?.name === 'string' ? me.name.trim() : '';
  const displayName = name || t('profile.addName');
  const active = orders.find((o) => !DONE.has(String(o.status)));
  const activeName = active?.items?.find((i) => i.name)?.name ?? null;
  const activeStatus = active ? statusLabel(String(active.status)) : '';
  const addressValue =
    addresses.length > 1
      ? `${addresses[0]?.label ?? ''} +${addresses.length - 1}`.trim()
      : (addresses[0]?.label ?? t('profile.addPin'));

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
            <Text style={[type.section, { color: colors.text }]} numberOfLines={1}>
              {displayName}
            </Text>
            {me.phone ? (
              <Text style={styles.muted} numberOfLines={1}>
                {me.phone}
              </Text>
            ) : null}
            {me.email ? (
              <Text style={styles.muted} numberOfLines={1}>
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
          { label: t('profile.orders'), value: String(orders.length), to: 'orders', testID: 'profile-stat-orders' },
          { label: t('profile.favourites'), value: String(favorites.size), to: 'favorites', testID: 'profile-stat-favourites' },
          { label: t('profile.addresses'), value: String(addresses.length), to: 'addressPicker', testID: 'profile-stat-addresses' },
          { label: t('profile.wallet'), value: coinsLoaded ? formatPaisa(coinsPaisa) : '—', to: 'wallet', testID: 'profile-stat-wallet' },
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
            <Text style={styles.muted} numberOfLines={1}>{s.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {active ? (
        <TouchableOpacity
          style={[styles.card, { borderColor: colors.border, borderRadius: radius.md, padding: space.sm, marginTop: 8 }]}
          onPress={() =>
            (navigation as any).navigate('orders', { screen: 'orderTracking', params: { orderId: active.id } })
          }
          accessibilityRole="button"
          accessibilityLabel={
            activeName ? `${activeName}, ${activeStatus}. Track order` : `${activeStatus}. Track order`
          }
          testID="profile-active-order"
        >
          <View style={[styles.rowIcon, { backgroundColor: colors.accentPale }]}>
            <Feather name="package" size={18} color={colors.accentDeep} accessibilityElementsHidden />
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
          <Text style={[type.label, { color: colors.accentDeep }]}>{t('profile.track')}</Text>
        </TouchableOpacity>
      ) : null}

      <Text style={styles.section} accessibilityRole="header">
        {t('profile.account')}
      </Text>
      <SettingsGroup>
        <SettingsRow
          icon="clipboard"
          title={t('profile.orders')}
          value={orders[0] ? statusLabel(String(orders[0].status)) : undefined}
          interaction="navigation"
          onPress={() => go('orders')}
          hint="Opens your orders"
          testID="profile-orders"
        />
        <SettingsRow
          icon="heart"
          title={t('profile.favourites')}
          value={favorites.size > 0 ? `${favorites.size} ${t('profile.saved')}` : undefined}
          interaction="navigation"
          onPress={() => go('favorites')}
          hint="Opens your saved items"
          testID="profile-favourites"
        />
        <SettingsRow
          icon="map-pin"
          title={t('profile.addresses')}
          value={addressValue}
          interaction="navigation"
          onPress={() => go('addressPicker')}
          hint="Opens your delivery addresses"
          testID="profile-addresses"
        />
        {/* ponytail: coins endpoint is a balance, not a ledger — show it only after it loads. */}
        <SettingsRow
          icon="credit-card"
          title={t('profile.wallet')}
          value={coinsLoaded ? formatPaisa(coinsPaisa) : undefined}
          interaction="navigation"
          onPress={() => go('wallet')}
          hint="Opens your wallet"
          testID="profile-wallet"
        />
        <SettingsRow
          icon="tag"
          title={t('profile.offers')}
          interaction="navigation"
          onPress={() => go('offers')}
          hint="Opens offers"
          testID="profile-offers"
        />
        <SettingsRow
          icon="rotate-ccw"
          title={t('profile.returns')}
          interaction="navigation"
          onPress={() => go('returns')}
          hint="Opens returns"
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
          hint="Opens your notifications"
          testID="profile-notifications"
        />
        <SettingsRow
          icon="sliders"
          title={t('profile.notifSettings')}
          interaction="navigation"
          onPress={() => go('notificationSettings')}
          hint="Opens notification settings"
          testID="profile-notif-settings"
        />
        <SettingsRow
          icon="sun"
          title={t('settings.appearance')}
          value={appearance === 'system' ? 'System' : appearance === 'light' ? 'Light' : 'Dark'}
          interaction="navigation"
          onPress={() => go('settings', 'appearance')}
          hint="Opens appearance settings"
          testID="profile-appearance"
        />
        <SettingsRow
          icon="type"
          title={t('settings.language')}
          value={locale === 'en' ? 'English' : locale === 'hi' ? 'हिन्दी' : 'भोजपुरी'}
          interaction="navigation"
          onPress={() => go('settings', 'language')}
          hint="Opens language settings"
          testID="profile-language"
        />
        <SettingsRow
          icon="settings"
          title={t('profile.settings')}
          interaction="navigation"
          onPress={() => go('settings')}
          hint="Opens settings"
          testID="profile-settings"
        />
        <SettingsRow
          icon="shield"
          title={t('settings.privacyRow')}
          interaction="navigation"
          onPress={() => go('privacy')}
          hint="Opens privacy and security"
          testID="profile-privacy"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">
        {t('profile.support')}
      </Text>
      <SettingsGroup>
        <SettingsRow
          icon="help-circle"
          title={t('profile.help')}
          interaction="navigation"
          onPress={() => go('help')}
          hint="Opens the help center"
          testID="profile-help"
        />
        <SettingsRow
          icon="mail"
          title={t('profile.report')}
          interaction="action"
          onPress={onReportIssue}
          hint="Opens your email app"
          testID="profile-report"
        />
        <SettingsRow
          icon="star"
          title={t('profile.rate')}
          interaction="action"
          onPress={() => void onRate()}
          hint="Opens the app listing"
          testID="profile-rate"
        />
        <SettingsRow
          icon="share-2"
          title={t('profile.share')}
          interaction="action"
          onPress={onShare}
          hint="Opens the share sheet"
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
          hint="Asks for confirmation before signing out"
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
        onClose={() => setLogoutOpen(false)}
        actions={[
          { label: t('profile.stay'), kind: 'secondary', onPress: () => {} },
          { label: t('profile.logout'), kind: 'destructive', onPress: () => void handleLogout() },
        ]}
      />
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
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
    avatarText: { color: colors.textOnAccent, fontSize: 20, fontWeight: '700' },
    editPill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
    rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    statsRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
    stat: { flex: 1, paddingVertical: 12, paddingHorizontal: 4, alignItems: 'center', gap: 2, borderWidth: StyleSheet.hairlineWidth },
    version: {
      ...type.caption,
      color: colors.textMuted,
      textAlign: 'center',
      marginTop: 20,
    },
  });
}
