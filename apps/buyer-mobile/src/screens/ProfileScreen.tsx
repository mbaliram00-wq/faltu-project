/**
 * ProfileScreen — Phase 8.
 * User profile: me, addresses, favorites, membership, coins, invites.
 * Security surfaces (passkeys, sessions, login history) moved to SettingsScreen.
 */
import React, { useState, useCallback, useMemo } from 'react';
import {
  Alert,
  Button,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { SkeletonView } from '../components/SkeletonView';
import { useBottomChrome } from '../hooks/useBottomChrome';
import type { SkeletonBlock } from '../components/SkeletonView';

const PROFILE_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'avatar', widthRatio: 0.15, heightPx: 64 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
  { kind: 'text', widthRatio: 0.4, heightPx: 16 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
];



export function ProfileScreen() {
  const { colors, isDark } = useTheme();
  const navigation = useNavigation();
  const { clearToken } = useSecureAuth();
  const [status, setStatus] = useState('');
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

  const api = useBuyerApi();

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const [meData, r] = await Promise.all([api.me(), api.listDeliveryPins().catch(() => ({ items: [] }))]);
      setMe(meData);
      setAddresses(r.items ?? []);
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
    } catch { setFavorites([]); }
  }, [api]);

  const loadMembership = useCallback(async () => {
    try {
      const m = await api.getMembership();
      const c = await api.getCoins();
      setMembership(m);
      setCoinsPaisa(c.balancePaisa);
      setStatus(m ? `Pro ${(m as any).status} till ${new Date((m as any).expiresAt).toLocaleDateString()} · coins ₹${(c.balancePaisa / 100).toFixed(2)}` : 'No membership');
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }, [api]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([loadProfile(), loadFavorites()]).finally(() => setRefreshing(false));
  }, [loadProfile, loadFavorites]);

  const addAddress = useCallback(async () => {
    if (!newAddressLine1.trim()) { setStatus('Enter an address'); return; }
    try {
      await api.addDeliveryPin(0, 0, newAddressLabel.trim() || newAddressLine1.trim());
      setNewAddressLine1('');
      setNewAddressLabel('');
      const r = await api.listDeliveryPins();
      setAddresses(r.items ?? []);
      setStatus('Address added');
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }, [api, newAddressLine1, newAddressLabel]);

  const removeAddress = useCallback(
    async (id: string) => {
      try {
        const r = await api.removeDeliveryPin(id);
        setAddresses(r.items ?? []);
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [api],
  );

  const removeFavorite = useCallback(
    async (productId: string) => {
      try {
        const r = await api.removeFavorite(productId);
        setFavorites(r.items ?? []);
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [api],
  );

  const favsToCart = useCallback(async () => {
    try {
      const r = await api.favsToCart();
      setStatus(`${r.added} favorite(s) added to cart`);
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }, [api]);

  const claimInvite = useCallback(async () => {
    if (!inviteCode.trim()) { setStatus('Enter an invite code'); return; }
    try {
      await api.claimInvite(inviteCode.trim());
      const c = await api.getCoins();
      setCoinsPaisa(c.balancePaisa);
      setStatus('Pro claimed!');
    } catch (e: any) {
      setStatus(`Claim failed: ${String(e)}`);
    }
  }, [api, inviteCode]);

  const handleLogout = useCallback(async () => {
    await clearToken();
  }, [clearToken]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad }}
    >
      <Text style={styles.title}>Profile</Text>
      <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>

      {me ? (
        <View style={styles.card}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(me.name ?? me.phone ?? 'U').charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.mono}>{me.name ?? me.phone ?? String(me.sub).slice(0, 24)}</Text>
            {me.phone ? <Text style={styles.muted}>{me.phone}</Text> : null}
            {me.email ? <Text style={styles.muted}>{me.email}</Text> : null}
            <Text style={styles.muted}>Role: {me.role}</Text>
          </View>
        </View>
      ) : loading ? (
        <SkeletonView blocks={PROFILE_SKELETON_BLOCKS} />
      ) : (
        <Button title="Load profile" onPress={() => void loadProfile()} />
      )}

      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.fillBtn, { backgroundColor: colors.accent }]}
          activeOpacity={0.7}
          onPress={() => navigation.navigate('addressPicker' as never)}
          accessibilityLabel="Addresses"
          accessibilityRole="button"
        >
          <Text style={styles.fillBtnText}>Addresses</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.fillBtn, { backgroundColor: colors.accentSoft }]}
          activeOpacity={0.7}
          onPress={() => navigation.navigate('notifications' as never)}
          accessibilityLabel="Notifications"
          accessibilityRole="button"
        >
          <Text style={[styles.fillBtnText, { color: colors.accent }]}>Notifications</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.fillBtn, { backgroundColor: colors.danger }]}
          activeOpacity={0.7}
          onPress={() => void handleLogout()}
          accessibilityLabel="Log out"
          accessibilityRole="button"
        >
          <Text style={styles.fillBtnText}>Log out</Text>
        </TouchableOpacity>
      </View>

      {/* Membership */}
      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.fillBtn, { backgroundColor: colors.accent }]}
          activeOpacity={0.7}
          onPress={() => void loadMembership()}
          accessibilityLabel="View membership"
          accessibilityRole="button"
        >
          <Text style={styles.fillBtnText}>My Pro</Text>
        </TouchableOpacity>
        <TextInput
          style={[styles.input, { flex: 1, minHeight: 40 }]}
          value={inviteCode}
          onChangeText={setInviteCode}
          placeholder="INVITE-CODE"
          autoCapitalize="characters"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Invite code"
        />
        <TouchableOpacity
          style={[styles.fillBtn, { backgroundColor: colors.accent }]}
          activeOpacity={0.7}
          onPress={() => void claimInvite()}
          accessibilityLabel="Claim invite code"
          accessibilityRole="button"
        >
          <Text style={styles.fillBtnText}>Claim</Text>
        </TouchableOpacity>
      </View>
      {membership ? (
        <Text style={styles.muted}>
          Pro {(membership as any).status} till {new Date((membership as any).expiresAt).toLocaleDateString()} · coins ₹{(coinsPaisa / 100).toFixed(2)}
        </Text>
      ) : null}

      {/* Addresses */}
      <Text style={styles.section} accessibilityRole="header">Saved Addresses ({addresses.length})</Text>
      <View style={{ gap: 4, marginBottom: 8 }}>
        <TextInput
          style={[styles.input, { minHeight: 44 }]}
          placeholder="Address line 1"
          value={newAddressLine1}
          onChangeText={setNewAddressLine1}
          placeholderTextColor={colors.textMuted}
        />
        <TextInput
          style={[styles.input, { minHeight: 44 }]}
          placeholder="Label (home, work…)"
          value={newAddressLabel}
          onChangeText={setNewAddressLabel}
          placeholderTextColor={colors.textMuted}
        />
        <Button title="Add address" onPress={() => void addAddress()} />
      </View>
      {addresses.map((a) => (
        <View key={a.id} style={styles.card}>
          <View style={{ flex: 1 }}>
            <Text style={styles.mono}>{a.id.slice(0, 8)}…</Text>
            <Text style={styles.muted}>{a.label ?? '—'} · {a.citySlug ?? '—'} · {a.lat.toFixed(3)},{a.lng.toFixed(3)}</Text>
          </View>
          <TouchableOpacity
            style={[styles.fillBtn, { backgroundColor: colors.danger }]}
            activeOpacity={0.7}
            onPress={() => void removeAddress(a.id)}
            accessibilityLabel="Remove address"
          >
            <Text style={styles.fillBtnText}>Remove</Text>
          </TouchableOpacity>
        </View>
      ))}

      {/* Favorites */}
      <Text style={styles.section} accessibilityRole="header">Favorites ({favorites.length})</Text>
      <View style={styles.row}>
        <Button title="Load" onPress={() => void loadFavorites()} />
        {favorites.length > 0 ? <Button title="Add all to cart" onPress={() => void favsToCart()} /> : null}
      </View>
      {favorites.map((f) => (
        <View key={f.productId} style={styles.card}>
          <View style={{ flex: 1 }}>
            <Text style={styles.mono}>{f.productId.slice(0, 8)}…</Text>
            <Text style={styles.muted}>{f.name ?? '—'} · {f.storeId.slice(0, 8)}</Text>
          </View>
          <TouchableOpacity
            style={[styles.fillBtn, { backgroundColor: colors.danger }]}
            activeOpacity={0.7}
            onPress={() => void removeFavorite(f.productId)}
            accessibilityLabel="Remove from favorites"
          >
            <Text style={styles.fillBtnText}>Remove</Text>
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: 12 },
    muted: { color: colors.textMuted, fontSize: 13 },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace', fontSize: 12 },
    label: { marginTop: 8, fontWeight: '600', color: colors.textSecondary },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8,
      minHeight: 40, marginTop: 4, backgroundColor: colors.surface, color: colors.text, fontSize: 12,
    },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'center' },
    status: { marginTop: 4, color: colors.statusInfo, fontSize: 12 },
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: colors.text },
    card: {
      flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
    fillBtn: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, alignItems: 'center' },
    fillBtnText: { color: colors.textOnAccent, fontWeight: '600', fontSize: 12 },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
    avatarText: { color: colors.textOnAccent, fontSize: 18, fontWeight: '700' },
  });
}
