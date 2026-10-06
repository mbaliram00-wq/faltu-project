import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { AppButton } from '../components/AppButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { SkeletonView } from '../components/SkeletonView';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';

export function WalletScreen() {
  const { colors, radius } = useTheme();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const [coins, setCoins] = useState({ balancePaisa: 0, totalEarnedPaisa: 0, totalRedeemedPaisa: 0 });
  const [membership, setMembership] = useState<any>(null);
  const [code, setCode] = useState('');
  const [issued, setIssued] = useState('');
  // ponytail: backend wallet/coins API does not exist yet — show an honest
  // "not live" state instead of a raw 404 or a fake ₹0 balance.
  const [unavailable, setUnavailable] = useState(false);
  // First load must not flash ₹0 + "No membership yet" — skeletons hold the space.
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, m] = await Promise.all([api.raw.getCoins(), api.getMembership()]);
      setCoins(c);
      setMembership(m);
      setUnavailable(false);
    } catch {
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const claim = async () => {
    if (!code.trim()) { toast('info', 'Enter a code'); return; }
    try {
      await api.claimInvite(code.trim());
      toast('success', 'Invite claimed');
      setCode('');
      await load();
    } catch (e) {
      toast('error', errorMessage(e));
    }
  };

  const issue = async () => {
    const c = code.trim() || `FALTU${Date.now().toString(36).slice(-6).toUpperCase()}`;
    try {
      const r = await api.raw.issueInvite(c);
      setIssued(r.code);
      toast('success', `Code ${r.code}`);
    } catch (e) {
      toast('error', errorMessage(e));
    }
  };

  if (loading) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Wallet" onBack={() => navigation.goBack()} />
        <SkeletonView
          blocks={[
            { kind: 'image', widthRatio: 1, heightPx: 84 },
            { kind: 'text', widthRatio: 0.5, heightPx: 18 },
            { kind: 'text', widthRatio: 0.8, heightPx: 16 },
            { kind: 'button', widthRatio: 0.4, heightPx: 44 },
          ]}
        />
      </View>
    );
  }

  if (unavailable) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Wallet" onBack={() => navigation.goBack()} />
        <Text style={[type.body, { color: colors.textMuted, marginTop: 12 }]}>
          Wallet isn&apos;t live yet. Check back soon.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.root} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}>
      <ScreenHeader title="Wallet" onBack={() => navigation.goBack()} />

      <View style={[styles.hero, { backgroundColor: colors.accentPale, borderRadius: radius.md }]}>
        <Text style={[type.caption, { color: colors.textMuted }]}>Coins</Text>
        <Text style={[type.title, { color: colors.price }]}>{formatPaisa(coins.balancePaisa)}</Text>
        <Text style={[type.caption, { color: colors.textMuted }]}>
          Earned {formatPaisa(coins.totalEarnedPaisa)} · Redeemed {formatPaisa(coins.totalRedeemedPaisa)}
        </Text>
      </View>

      {membership ? (
        <Text style={[type.body, { color: colors.text, marginTop: 12 }]}>
          {membership.tier ?? 'Pro'}
          {membership.expiresAt ? ` · till ${new Date(membership.expiresAt).toLocaleDateString()}` : ''}
        </Text>
      ) : (
        <Text style={[type.caption, { color: colors.textMuted, marginTop: 12 }]}>No membership yet. Claim an invite below.</Text>
      )}

      <Text style={[type.section, { color: colors.text, marginTop: 20 }]}>Referral</Text>
      <TextInput
        style={styles.input}
        value={code}
        onChangeText={setCode}
        placeholder="INVITE-CODE"
        autoCapitalize="characters"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Invite code"
      />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
        <AppButton title="Claim" disabled={!code.trim()} onPress={() => void claim()} />
        {__DEV__ ? <AppButton title="Issue mine" variant="ghost" onPress={() => void issue()} /> : null}
      </View>
      {issued ? <Text style={[type.caption, { color: colors.accent, marginTop: 8 }]}>Share {issued}</Text> : null}
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
    back: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
    hero: { padding: 16, gap: 4 },
    input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8, minHeight: 44, marginTop: 8, backgroundColor: colors.surface, color: colors.text },
  });
}
