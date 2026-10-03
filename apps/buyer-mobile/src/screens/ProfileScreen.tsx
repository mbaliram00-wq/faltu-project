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
import { useBottomChrome } from '../hooks/useBottomChrome';
import { maxContentWidth } from '../theme/adaptive';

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
};

export function ProfileScreen() {
  const { colors, radius, space } = useTheme();
  const navigation = useNavigation();
  const { clearToken } = useSecureAuth();
  const { orders } = useOrders();
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [favorites, setFavorites] = useState<any[]>([]);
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

  const loadFavorites = useCallback(async () => {
    try {
      const f = await api.listFavorites();
      setFavorites(f.items ?? []);
    } catch {
      setFavorites([]);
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
      void loadProfile();
      void loadFavorites();
      if (!booted.current) void loadMembership();
    }, [loadProfile, loadFavorites, loadMembership]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([loadProfile(), loadFavorites(), loadMembership()]).finally(() => setRefreshing(false));
  }, [loadProfile, loadFavorites, loadMembership]);

  const handleLogout = useCallback(async () => {
    setLogoutOpen(false);
    await clearToken();
  }, [clearToken]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);
  const displayName = me?.name?.trim() || me?.phone || 'Your account';

  const account: Row[] = [
    {
      icon: 'clipboard',
      label: 'Orders',
      sub: orders[0] ? String(orders[0].status).replace(/_/g, ' ') : undefined,
      to: 'orders',
    },
    // ponytail: no coins backend exists, so show a balance only when one loaded —
    // never render a fabricated ₹0.
    { icon: 'credit-card', label: 'Wallet', sub: coinsLoaded ? formatPaisa(coinsPaisa) : undefined, to: 'wallet' },
    { icon: 'map-pin', label: 'Addresses', sub: addresses[0]?.label ?? 'Add a delivery pin', to: 'addressPicker' },
    { icon: 'heart', label: 'Favourites', sub: favorites.length ? `${favorites.length} saved` : 'None yet', to: 'favorites' },
    { icon: 'tag', label: 'Offers', to: 'offers' },
    { icon: 'rotate-ccw', label: 'Returns', to: 'returns' },
  ];
  const prefs: Row[] = [
    { icon: 'bell', label: 'Notifications', to: 'notifications' },
    { icon: 'settings', label: 'Settings', to: 'settings' },
  ];
  const support: Row[] = [
    { icon: 'help-circle', label: 'Help', to: 'help' },
  ];

  const go = (to: string) => (navigation as any).navigate(to);

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad + MIN_TAP_TARGET }}
    >
      <Text style={styles.title} accessibilityRole="header">Profile</Text>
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
          <View style={styles.avatar} accessibilityLabel="Avatar">
            <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]} numberOfLines={1}>{displayName}</Text>
            {me.phone && displayName !== me.phone ? <Text style={styles.muted}>{me.phone}</Text> : null}
            {me.email ? <Text style={styles.muted} numberOfLines={1}>{me.email}</Text> : null}
          </View>
          <Feather name="chevron-right" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      ) : loading ? (
        <SkeletonView blocks={PROFILE_SKELETON_BLOCKS} />
      ) : (
        <AppButton title="Retry profile" onPress={() => void loadProfile()} />
      )}

      <Text style={styles.section} accessibilityRole="header">Account</Text>
      <Menu rows={account} colors={colors} styles={styles} onPress={go} />

      <Text style={styles.section} accessibilityRole="header">Preferences</Text>
      <Menu rows={prefs} colors={colors} styles={styles} onPress={go} />

      <Text style={styles.section} accessibilityRole="header">Support</Text>
      <Menu rows={support} colors={colors} styles={styles} onPress={go} />

      <TouchableOpacity
        style={[styles.menuRow, styles.logoutRow, { borderColor: colors.border, borderRadius: radius.md }]}
        onPress={() => setLogoutOpen(true)}
        testID="profile-logout"
        accessibilityRole="button"
        accessibilityLabel="Log out"
      >
        <View style={[styles.menuIcon, { backgroundColor: colors.accentPale }]}>
          <Feather name="log-out" size={16} color={colors.danger} />
        </View>
        <Text style={[type.bodyStrong, { color: colors.danger, flex: 1 }]}>Log out</Text>
      </TouchableOpacity>

      <DialogModal
        visible={logoutOpen}
        title="Log out?"
        body="You will need to sign in again to order."
        onClose={() => setLogoutOpen(false)}
        actions={[
          { label: 'Stay signed in', kind: 'secondary', onPress: () => {} },
          { label: 'Log out', kind: 'destructive', onPress: () => void handleLogout() },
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
  onPress: (to: string) => void;
}) {
  return (
    <View style={[styles.menu, { borderColor: colors.border }]}>
      {rows.map((row, i) => (
        <TouchableOpacity
          key={row.to}
          style={[styles.menuRow, i === rows.length - 1 && { borderBottomWidth: 0 }]}
          onPress={() => onPress(row.to)}
          accessibilityRole="button"
          accessibilityLabel={row.sub ? `${row.label}, ${row.sub}` : row.label}
        >
          <View style={[styles.menuIcon, { backgroundColor: colors.accentPale }]}>
            <Feather name={row.icon} size={16} color={colors.accentDeep} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]}>{row.label}</Text>
            {row.sub ? <Text style={styles.muted}>{row.sub}</Text> : null}
          </View>
          <Feather name="chevron-right" size={16} color={colors.textMuted} />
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
    menu: { borderWidth: 1, backgroundColor: colors.surface, overflow: 'hidden', borderRadius: 12 },
    menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, minHeight: MIN_TAP_TARGET, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    menuIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    logoutRow: { marginTop: 10, borderWidth: 1, backgroundColor: colors.surface },
  });
}
