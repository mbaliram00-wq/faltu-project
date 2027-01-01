import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { MIN_TAP_TARGET, type } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import { ScreenHeader } from '../components/ScreenHeader';
import { formatPaisa } from '../components/PriceText';
import { useCart } from '../state/CartProvider';
import { maxContentWidth } from '../theme/adaptive';
import type { PromoCode } from '@faltu/api-client';
import { localizedStatusLabel } from '../utils/statusLabel';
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

  const requestId = useRef(0);
  const load = useCallback(async (refresh = false) => {
    const id = ++requestId.current;
    setError('');
    if (refresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
      setRefreshing(false);
    }
    try {
      const r = await api.raw.listPromos({ limit: 50 });
      if (id !== requestId.current) return;
      setPromos((Array.isArray(r) ? r : (r as any).items ?? []) as PromoCode[]);
      setError('');
    } catch (e) {
      if (id !== requestId.current) return;
      setError(errorMessage(e));
      setPromos([]);
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api]);

  useEffect(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [load]);
  const enabledPromos = useMemo(() => promos.filter((p) => p.enabled !== false), [promos]);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const hasCartItems = Boolean(cart?.items?.length);
  const apply = (code: string) => {
    if (!hasCartItems) {
      (navigation as any).navigate('home');
      return;
    }
    // Prefill the checkout field only; the server determines eligibility.
    (navigation as any).navigate('cart', { screen: 'checkout', params: { promoCode: code } });
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('offers.title')} onBack={() => navigation.goBack()} />
      <FlatList
        style={{ flex: 1 }}
        data={enabledPromos}
        keyExtractor={(p: PromoCode) => p.code}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        contentContainerStyle={{ flexGrow: 1 }}
        ListEmptyComponent={
          error ? <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} onCTA={() => void load()} /> : loading || refreshing ? (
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
              {item.description || localizedStatusLabel(String(item.kind ?? ''), t)}
            </Text>
            {/* Skip the amount line when the description already says it ("Flat ₹50 off") */}
            {item.discountPaisa && !item.description?.includes(formatPaisa(item.discountPaisa)) ? (
              <Text style={[type.caption, { color: colors.priceSavings, marginTop: 4 }]}>{formatPaisa(item.discountPaisa)} {t('offers.off')}</Text>
            ) : null}
            {!hasCartItems ? (
              <Text style={[type.caption, { color: colors.textMuted, marginTop: 8 }]}>{t('offers.emptyCartHint')}</Text>
            ) : null}
            <TouchableOpacity
              onPress={() => apply(item.code)}
              style={[styles.apply, { backgroundColor: colors.accent, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel={t(hasCartItems ? 'offers.applyLabel' : 'offers.shopLabel').replace('{code}', item.code)}
            >
              <Text style={[type.label, { color: colors.textOnAccentPrimary }]}>{t(hasCartItems ? 'offers.apply' : 'offers.shop')}</Text>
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
    apply: { marginTop: 12, minHeight: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
  });
}
