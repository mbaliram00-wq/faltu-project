/**
 * ProfileScreen — account command center.
 * Identity, grouped actions, logout. Child screens own their own forms.
 */
import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { AppButton } from '../components/AppButton';
import { DialogModal } from '../components/DialogModal';
import { formatPaisa } from '../components/PriceText';
import { useOrders } from '../state/OrdersContext';
import { logEvent } from '../observability/logger';
import { useLocale } from '../i18n/LocaleProvider';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { useFavorites } from '../state/FavoritesContext';
import { useInbox } from '../state/InboxProvider';
import { maxContentWidth } from '../theme/adaptive';
import { statusLabel } from '../utils/statusLabel';

const DONE = new Set(['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'REJECTED']);

const PROFILE_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'avatar', widthRatio: 0.15, heightPx: 64 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
  { kind: 'text', widthRatio: 0.4, heightPx: 16 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
];

type Row = {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  sub?: string;
  to: string;
  testID?: string;
  focus?: string;
};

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
  const [me, setMe] = useState<any>(null);
  const [addresses, setAddresses] = useState<any[]>([]);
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
    void Promise.all([loadProfile(), loadMembership()]).finally(() => setRefreshing(false));
  }, [loadProfile, loadMembership]);

  const handleLogout = useCallback(async () => {
    setLogoutOpen(false);
    await clearToken();
  }, [clearToken]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);
  const name = typeof me?.name === 'string' ? me.name.trim() : '';
  const displayName = name || t('profile.addName');
  const active = orders.find((o) => !DONE.has(String(o.status)));
  const activeName = active?.items?.find((i) => i.name)?.name ?? null;
  const activeStatus = active ? statusLabel(String(active.status)) : '';

  const shortcuts: Row[] = [
    {
      icon: 'clipboard',
      label: t('profile.orders'),
      sub: orders[0] ? statusLabel(String(orders[0].status)) : undefined,
      to: 'orders',
      testID: 'profile-orders',
    },
    {
      icon: 'heart',
      label: t('profile.favourites'),
      sub: favorites.size > 0 ? `${favorites.size} saved` : undefined,
      to: 'favorites',
      testID: 'profile-favourites',
    },
    {
      icon: 'map-pin',
      label: t('profile.addresses'),
      sub: addresses.length > 1
        ? `${addresses[0]?.label ?? ''} +${addresses.length - 1}`
        : (addresses[0]?.label ?? t('profile.addPin')),
      to: 'addressPicker',
      testID: 'profile-addresses',
    },
    // ponytail: coins endpoint is a balance, not a ledger — show it only after it loads.
    { icon: 'credit-card', label: t('profile.wallet'), sub: coinsLoaded ? formatPaisa(coinsPaisa) : undefined, to: 'wallet', testID: 'profile-wallet' },
  ];
  const more: Row[] = [
    { icon: 'tag', label: t('profile.offers'), to: 'offers', testID: 'profile-offers' },
    { icon: 'rotate-ccw', label: t('profile.returns'), to: 'returns', testID: 'profile-returns' },
  ];
  const prefs: Row[] = [
    {
      icon: 'bell',
      label: t('profile.inbox'),
      sub: unreadCount > 0 ? `${unreadCount} unread` : undefined,
      to: 'notifications',
      testID: 'profile-notifications',
    },
    {
      icon: 'sun',
      label: t('settings.appearance'),
      sub: appearance === 'system' ? 'System' : appearance === 'light' ? 'Light' : 'Dark',
      to: 'settings',
      focus: 'appearance',
      testID: 'profile-appearance',
    },
    {
      icon: 'type',
      label: t('settings.language'),
      sub: locale === 'en' ? 'English' : locale === 'hi' ? 'हिन्दी' : 'भोजपुरी',
      to: 'settings',
      focus: 'language',
      testID: 'profile-language',
    },
    { icon: 'settings', label: t('profile.settings'), to: 'settings', testID: 'profile-settings' },
    { icon: 'shield', label: t('settings.privacyRow'), to: 'privacy', testID: 'profile-privacy' },
  ];
  const support: Row[] = [
    { icon: 'help-circle', label: t('profile.help'), to: 'help', testID: 'profile-help' },
  ];

  const go = (to: string, focus?: string) => {
    (navigation as any).navigate(to, to === 'settings' ? { focus: focus ?? null } : undefined);
  };

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad + MIN_TAP_TARGET }}
    >
      <Text style={styles.title} accessibilityRole="header">{t('profile.title')}</Text>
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
          style={[styles.identity, { borderColor: colors.border, borderRadius: radius.md, padding: space.sm }]}
          accessibilityRole="button"
          accessibilityLabel={`Signed in as ${displayName}. Edit profile`}
          onPress={() => go('editProfile')}
          testID="profile-edit"
        >
          <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text style={styles.avatarText}>{name ? name.charAt(0).toUpperCase() : '?'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]}>{displayName}</Text>
            {me.phone ? <Text style={styles.muted}>{me.phone}</Text> : null}
            {me.email ? <Text style={styles.muted} numberOfLines={1}>{me.email}</Text> : null}
          </View>
          <Text style={[type.caption, { color: colors.accentDeep }]}>{t('profile.edit')}</Text>
        </TouchableOpacity>
      ) : loading ? (
        <SkeletonView blocks={PROFILE_SKELETON_BLOCKS} />
      ) : (
        <AppButton title={t('profile.retry')} onPress={() => void loadProfile()} />
      )}

      {active ? (
        <TouchableOpacity
          style={[styles.identity, { borderColor: colors.border, borderRadius: radius.md, padding: space.sm, marginTop: 8 }]}
          onPress={() => (navigation as any).navigate('orders', { screen: 'orderTracking', params: { orderId: active.id } })}
          accessibilityRole="button"
          accessibilityLabel={activeName ? `${activeName}, ${activeStatus}. Track order` : `${activeStatus}. Track order`}
          testID="profile-active-order"
        >
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]}>{activeName ?? activeStatus}</Text>
            {activeName ? <Text style={styles.muted}>{activeStatus}</Text> : null}
          </View>
          <Text style={[type.caption, { color: colors.accentDeep }]}>{t('profile.track')}</Text>
        </TouchableOpacity>
      ) : null}

      <Text style={styles.section} accessibilityRole="header">{t('profile.account')}</Text>
      <Menu rows={shortcuts} colors={colors} styles={styles} onPress={go} />
      <Menu rows={more} colors={colors} styles={styles} onPress={go} />

      <Text style={styles.section} accessibilityRole="header">{t('profile.preferences')}</Text>
      <Menu rows={prefs} colors={colors} styles={styles} onPress={go} />

      <Text style={styles.section} accessibilityRole="header">{t('profile.support')}</Text>
      <Menu rows={support} colors={colors} styles={styles} onPress={go} />

      <TouchableOpacity
        style={[styles.menuRow, styles.logoutRow, { borderColor: colors.border, borderRadius: radius.md }]}
        onPress={() => setLogoutOpen(true)}
        testID="profile-logout"
        accessibilityRole="button"
        accessibilityLabel={t('profile.logout')}
      >
        <Feather name="log-out" size={18} color={colors.danger} accessibilityElementsHidden />
        <Text style={[type.bodyStrong, { color: colors.danger, flex: 1 }]}>{t('profile.logout')}</Text>
      </TouchableOpacity>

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

function Menu({
  rows,
  colors,
  styles,
  onPress,
}: {
  rows: Row[];
  colors: ReturnType<typeof useTheme>['colors'];
  styles: ReturnType<typeof makeStyles>;
  onPress: (to: string, focus?: string) => void;
}) {
  return (
    <View style={[styles.menu, { borderColor: colors.border }]}>
      {rows.map((row, i) => (
        <TouchableOpacity
          key={row.testID ?? row.to}
          style={[styles.menuRow, i === rows.length - 1 && { borderBottomWidth: 0 }]}
          onPress={() => onPress(row.to, row.focus)}
          accessibilityRole="button"
          accessibilityLabel={row.sub ? `${row.label}, ${row.sub}` : row.label}
          testID={row.testID}
        >
          <Feather name={row.icon} size={18} color={colors.text} accessibilityElementsHidden />
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]}>{row.label}</Text>
            {row.sub ? <Text style={styles.muted}>{row.sub}</Text> : null}
          </View>
          <Feather name="chevron-right" size={16} color={colors.textMuted} accessibilityElementsHidden />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    title: { ...type.title, color: colors.text, marginBottom: 8 },
    muted: { color: colors.textMuted, fontSize: 13 },
    status: { marginTop: 4, marginBottom: 8 },
    section: { ...type.caption, color: colors.textMuted, marginTop: 14, marginBottom: 6, fontWeight: '700' },
    identity: {
      flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8,
      borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.surface,
    },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
    avatarText: { color: colors.textOnAccent, fontSize: 18, fontWeight: '700' },
    menu: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden', borderRadius: 12, marginTop: 8 },
    menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, minHeight: MIN_TAP_TARGET, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    logoutRow: { marginTop: 10, borderWidth: 1, backgroundColor: colors.surface },
  });
}
