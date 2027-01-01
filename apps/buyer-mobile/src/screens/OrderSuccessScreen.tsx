import React, { useEffect, useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { formatPaisa } from '../components/PriceText';
import { maxContentWidth } from '../theme/adaptive';
import { useLocale } from '../i18n/LocaleProvider';

export function OrderSuccessScreen() {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const orderId = String(route.params?.orderId ?? '');
  const totalPaisa = Number(route.params?.totalPaisa ?? 0);
  const eta = route.params?.eta as number | null | undefined;
  const styles = useMemo(() => makeStyles(colors), [colors]);

  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e) => {
      if (e.data.action.type !== 'GO_BACK' && e.data.action.type !== 'POP') return;
      e.preventDefault();
      (navigation as any).navigate('home');
    });
    return unsub;
  }, [navigation]);

  return (
    <View style={styles.root} testID="order-confirmation">
      <View style={[styles.badge, { backgroundColor: colors.accentPale, borderRadius: radius.full }]}>
        <Feather name="check" size={36} color={colors.accent}  importantForAccessibility="no" />
      </View>
      <Text style={[type.title, { color: colors.text, textAlign: 'center' }]}>{t('orderSuccess.title')}</Text>
      <Text style={[type.body, { color: colors.textMuted, textAlign: 'center' }]}>
        {eta != null ? t('orderSuccess.arriving').replace('{minutes}', String(eta)) : t('orderSuccess.confirming')}
      </Text>
      {orderId ? <Text style={[type.caption, { color: colors.textMuted }]}>#{orderId.slice(0, 8)}</Text> : null}
      {totalPaisa > 0 ? <Text style={[type.section, { color: colors.price }]}>{formatPaisa(totalPaisa)}</Text> : null}

      <TouchableOpacity
        style={[styles.btn, { backgroundColor: colors.accent, borderRadius: radius.sm, marginTop: space.md }]}
        onPress={() => {
          const nav = navigation as any;
          // Focus the orders tab bare first: a deep {screen} navigate against an
          // unfocused tab REPLACES its stack (singleton → back bubbles to the
          // previous tab), so the push must follow a separate tab focus.
          nav.navigate('orders');
          setTimeout(
            () => nav.navigate('orders', { screen: 'orderTracking', params: { orderId } }),
            0,
          );
        }}
        testID="order-track"
        accessibilityRole="button"
        accessibilityLabel={t('orderSuccess.track')}
      >
        <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary }]}>{t('orderSuccess.track')}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.btn, { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm }]}
        onPress={() => (navigation as any).navigate('home')}
        accessibilityRole="button"
        accessibilityLabel={t('orderSuccess.continue')}
      >
        <Text style={[type.bodyStrong, { color: colors.text }]}>{t('orderSuccess.continue')}</Text>
      </TouchableOpacity>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 24, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%', alignItems: 'center', justifyContent: 'center', gap: 8 },
    badge: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
    btn: { minHeight: MIN_TAP_TARGET + 4, width: '100%', alignItems: 'center', justifyContent: 'center' },
  });
}
