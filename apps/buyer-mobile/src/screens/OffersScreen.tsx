import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import { ScreenHeader } from '../components/ScreenHeader';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { useCart } from '../state/CartProvider';
import { maxContentWidth } from '../theme/adaptive';
import type { PromoCode } from '@faltu/api-client';
import { statusLabel } from '../utils/statusLabel';
import { useLocale } from '../i18n/LocaleProvider';

export function OffersScreen() {
  const { colors, radius } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { cart } = useCart();
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [error, setError] = useState('');
  // First load must not flash "No offers right now" — skeletons hold the space.
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.raw.listPromos({ limit: 50 });
      setPromos((Array.isArray(r) ? r : (r as any).items ?? []) as PromoCode[]);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
      setPromos([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const apply = (code: string) => {
    toast('success', t('offers.ready').replace('{code}', code));
    if (cart?.items?.length) {
      (navigation as any).navigate('cart', { screen: 'checkout', params: { promoCode: code } });
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('offers.title')} onBack={() => navigation.goBack()} />
      {error ? <EmptyStateView kind="offline" onCTA={() => void load()} /> : null}
      <FlatList
        style={{ flex: 1 }}
        data={promos.filter((p: PromoCode) => p.enabled !== false)}
        keyExtractor={(p: PromoCode) => p.code}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
        contentContainerStyle={{ flexGrow: 1 }}
        ListEmptyComponent={
          error ? null : loading ? (
            <SkeletonView
              count={3}
              blocks={[
                { kind: 'text', widthRatio: 0.3, heightPx: 26 },
                { kind: 'text', widthRatio: 0.7, heightPx: 16 },
                { kind: 'text', widthRatio: 0.5, heightPx: 16 },
              ]}
            />
          ) : (
            <EmptyStateView kind="offers" onCTA={() => (navigation as any).navigate('home')} />
          )
        }
        renderItem={({ item }: { item: PromoCode }) => (
          <View style={[styles.card, { borderRadius: radius.md, borderColor: colors.accent, backgroundColor: colors.surface }]}>
            <View style={[styles.code, { backgroundColor: colors.accentPale, borderRadius: radius.sm }]}>
              <Text style={[type.bodyStrong, { color: colors.accentDeep }]}>{item.code}</Text>
            </View>
            <Text style={[type.body, { color: colors.text, marginTop: 8 }]}>
              {item.description || statusLabel(String(item.kind ?? ''))}
            </Text>
            {/* Skip the amount line when the description already says it ("Flat ₹50 off") */}
            {item.discountPaisa && !item.description?.includes(formatPaisa(item.discountPaisa)) ? (
              <Text style={[type.caption, { color: colors.priceSavings, marginTop: 4 }]}>{formatPaisa(item.discountPaisa)} {t('offers.off')}</Text>
            ) : null}
            <TouchableOpacity
              onPress={() => apply(item.code)}
              style={[styles.apply, { backgroundColor: colors.accent, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel={t('offers.applyLabel').replace('{code}', item.code)}
            >
              <Text style={[type.label, { color: colors.textOnAccentPrimary }]}>{t('offers.apply')}</Text>
            </TouchableOpacity>
          </View>
        )}
      />
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    card: { padding: 14, borderWidth: 1, borderStyle: 'dashed', marginBottom: 10 },
    code: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4 },
    apply: { marginTop: 12, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  });
}
