/**
 * ProfileScreen — Phase 8.
 * User profile: me, addresses, favorites, membership, coins, invites.
 * Security surfaces (passkeys, sessions, login history) live in SettingsScreen.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { AppButton } from '../components/AppButton';
import { EmptyStateView } from '../components/EmptyStateView';
import { DialogModal } from '../components/DialogModal';
import { formatPaisa } from '../components/PriceText';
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

export function ProfileScreen() {
  const { colors, radius, space } = useTheme();
  const navigation = useNavigation();
  const { clearToken } = useSecureAuth();
  const [status, setStatus] = useState('');
  const [statusIsError, setStatusIsError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [favorites, setFavorites] = useState<any[]>([]);
  const [membership, setMembership] = useState<any>(null);
  const [coinsPaisa, setCoinsPaisa] = useState(0);
  const [inviteCode, setInviteCode] = useState('');
  const [newAddressLine1, setNewAddressLine1] = useState('');
  const [newAddressLabel, setNewAddressLabel] = useState('');
  const [logoutOpen, setLogoutOpen] = useState(false);

  const api = useBuyerApi();

  const setStatusMsg = useCallback((msg: string, isError = false) => {
    setStatus(msg);
    setStatusIsError(isError);
  }, []);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const [meData, r] = await Promise.all([api.me(), api.listDeliveryPins().catch(() => ({ items: [] }))]);
      setMe(meData);
      setAddresses(r.items ?? []);
      setStatusMsg('');
    } catch (e) {
      setStatusMsg(errorMessage(e), true);
    } finally {
      setLoading(false);
    }
  }, [api, setStatusMsg]);

  const loadFavorites = useCallback(async () => {
    try {
      const f = await api.listFavorites();
      setFavorites(f.items ?? []);
    } catch (e) {
      setFavorites([]);
      setStatusMsg(errorMessage(e), true);
    }
  }, [api, setStatusMsg]);

  const loadMembership = useCallback(async () => {
    try {
      const m = await api.getMembership();
      const c = await api.getCoins();
      setMembership(m);
      setCoinsPaisa(c.balancePaisa);
      setStatusMsg(m ? `Pro ${(m as any).status} till ${new Date((m as any).expiresAt).toLocaleDateString()} · coins ${formatPaisa(c.balancePaisa)}` : 'No membership');
    } catch (e) {
      setStatusMsg(errorMessage(e), true);
    }
  }, [api, setStatusMsg]);

  useEffect(() => {
    void loadProfile();
    void loadFavorites();
    void loadMembership();
  }, [loadProfile, loadFavorites, loadMembership]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([loadProfile(), loadFavorites(), loadMembership()]).finally(() => setRefreshing(false));
  }, [loadProfile, loadFavorites, loadMembership]);

  const addAddress = useCallback(async () => {
    if (!newAddressLine1.trim()) { setStatusMsg('Enter an address', true); return; }
    try {
      await api.addDeliveryPin(0, 0, newAddressLabel.trim() || newAddressLine1.trim());
      setNewAddressLine1('');
      setNewAddressLabel('');
      const r = await api.listDeliveryPins();
      setAddresses(r.items ?? []);
      setStatusMsg('Address added');
    } catch (e) {
      setStatusMsg(errorMessage(e), true);
    }
  }, [api, newAddressLine1, newAddressLabel, setStatusMsg]);

  const removeAddress = useCallback(
    async (id: string) => {
      try {
        const r = await api.removeDeliveryPin(id);
        setAddresses(r.items ?? []);
      } catch (e) {
        setStatusMsg(errorMessage(e), true);
      }
    },
    [api, setStatusMsg],
  );

  const removeFavorite = useCallback(
    async (productId: string) => {
      try {
        const r = await api.removeFavorite(productId);
        setFavorites(r.items ?? []);
      } catch (e) {
        setStatusMsg(errorMessage(e), true);
      }
    },
    [api, setStatusMsg],
  );

  const favsToCart = useCallback(async () => {
    try {
      const r = await api.favsToCart();
      setStatusMsg(`${r.added} favorite(s) added to cart`);
    } catch (e) {
      setStatusMsg(errorMessage(e), true);
    }
  }, [api, setStatusMsg]);

  const claimInvite = useCallback(async () => {
    if (!inviteCode.trim()) { setStatusMsg('Enter an invite code', true); return; }
    try {
      await api.claimInvite(inviteCode.trim());
      const c = await api.getCoins();
      setCoinsPaisa(c.balancePaisa);
      setStatusMsg('Pro claimed!');
    } catch (e: any) {
      setStatusMsg(`Claim failed: ${errorMessage(e)}`, true);
    }
  }, [api, inviteCode, setStatusMsg]);

  const handleLogout = useCallback(async () => {
    setLogoutOpen(false);
    await clearToken();
  }, [clearToken]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);

  const fmtCoords = (a: any) =>
    a.lat || a.lng ? `${Number(a.lat ?? 0).toFixed(3)}, ${Number(a.lng ?? 0).toFixed(3)}` : 'No GPS pin';

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad + MIN_TAP_TARGET }}
    >
      <Text style={styles.title}>Profile</Text>
      {status ? (
        <Text
          style={[type.caption, styles.status, { color: statusIsError ? colors.statusError : colors.statusInfo }]}
          accessibilityLiveRegion="polite"
        >
          {status}
        </Text>
      ) : null}

      {me ? (
        <View style={[styles.card, { borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space.sm }]}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(me.name ?? me.phone ?? 'U').charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={type.bodyStrong}>{me.name ?? me.phone ?? String(me.sub).slice(0, 24)}</Text>
            {me.phone ? <Text style={styles.muted}>{me.phone}</Text> : null}
            {me.email ? <Text style={styles.muted}>{me.email}</Text> : null}
          </View>
        </View>
      ) : loading ? (
        <SkeletonView blocks={PROFILE_SKELETON_BLOCKS} />
      ) : (
        <AppButton title="Retry profile" onPress={() => void loadProfile()} />
      )}

      <View style={[styles.menu, { borderColor: colors.border, borderRadius: radius.md }]}>
        {[
          { icon: 'credit-card' as const, label: 'Wallet', sub: membership ? `${membership.tier ?? 'Pro'} · ${formatPaisa(coinsPaisa)}` : formatPaisa(coinsPaisa), to: 'wallet' },
          { icon: 'heart' as const, label: 'Favourites', sub: favorites.length ? `${favorites.length} saved` : 'None yet', to: 'favorites' },
          { icon: 'tag' as const, label: 'Offers', to: 'offers' },
          { icon: 'rotate-ccw' as const, label: 'Returns', to: 'returns' },
          { icon: 'map-pin' as const, label: 'Addresses', sub: addresses[0]?.label ?? 'Add a pin', to: 'addressPicker' },
          { icon: 'bell' as const, label: 'Notifications', to: 'notifications' },
          { icon: 'help-circle' as const, label: 'Help', to: 'help' },
          { icon: 'settings' as const, label: 'Settings', to: 'settings' },
        ].map((row) => (
          <TouchableOpacity
            key={row.to}
            style={styles.menuRow}
            onPress={() => navigation.navigate(row.to as never)}
            accessibilityRole="button"
            accessibilityLabel={row.label}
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

      <TouchableOpacity
        style={[styles.menuRow, { marginTop: 12 }]}
        onPress={() => setLogoutOpen(true)}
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

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    title: { ...type.title, color: colors.text, marginBottom: 12 },
    muted: { color: colors.textMuted, fontSize: 13 },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace', fontSize: 12 },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8,
      marginTop: 4, backgroundColor: colors.surface, color: colors.text, fontSize: 14,
    },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
    status: { marginTop: 4 },
    section: { ...type.section, marginTop: 16, marginBottom: 8, color: colors.text },
    card: {
      flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
    avatarText: { color: colors.textOnAccent, fontSize: 18, fontWeight: '700' },
    menu: { marginTop: 16, borderWidth: 1, backgroundColor: colors.surface, overflow: 'hidden' },
    menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 12, minHeight: MIN_TAP_TARGET, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    menuIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  });
}
