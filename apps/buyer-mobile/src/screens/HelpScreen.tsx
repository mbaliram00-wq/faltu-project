import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { ScreenHeader } from '../components/ScreenHeader';
import { maxContentWidth } from '../theme/adaptive';
import { useOrders } from '../state/OrdersContext';
import { useLocale } from '../i18n/LocaleProvider';

const FAQ = [
  { q: 'Where is my order?', a: 'Open Orders, then Track. Status updates as the store packs and the rider picks up.' },
  { q: 'How do I cancel?', a: 'Cancel from the order while the store is still packing. This cannot be undone.' },
  { q: 'How do refunds work?', a: 'Request a return from the order. Progress shows under Returns.' },
  { q: 'Promo not applying?', a: 'Check the minimum on Offers. Enter the code at checkout — any case works.' },
  { q: 'Change address?', a: 'Profile → Addresses, or Deliver to on Checkout before you pay.' },
];

export function HelpScreen() {
  const { colors, radius } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const { orders } = useOrders();
  const active = orders.find((o) => !['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'REJECTED'].includes(String(o.status)));
  const [open, setOpen] = useState<number | null>(0);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <ScrollView style={styles.root}>
      <ScreenHeader title={t('help.title')} onBack={() => navigation.goBack()} />
      {active ? (
        <TouchableOpacity
          style={styles.link}
          onPress={() => (navigation as any).navigate('orders', { screen: 'orderTracking', params: { orderId: active.id } })}
          accessibilityRole="button"
          accessibilityLabel="Help with current order"
        >
          <Text style={[type.label, { color: colors.accent }]}>{t('help.current')}</Text>
        </TouchableOpacity>
      ) : null}
      {FAQ.map((f, i) => (
        <TouchableOpacity
          key={f.q}
          onPress={() => setOpen(open === i ? null : i)}
          style={[styles.item, { borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface }]}
          accessibilityRole="button"
          accessibilityLabel={f.q}
          accessibilityState={{ expanded: open === i }}
        >
          <View style={styles.qRow}>
            <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]}>{f.q}</Text>
            <Feather name={open === i ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
          </View>
          {open === i ? <Text style={[type.body, { color: colors.textSecondary, marginTop: 8 }]}>{f.a}</Text> : null}
        </TouchableOpacity>
      ))}
      <TouchableOpacity style={styles.link} onPress={() => (navigation as any).navigate('orders')} accessibilityRole="button">
        <Text style={[type.label, { color: colors.accent }]}>My orders</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.link} onPress={() => (navigation as any).navigate('returns')} accessibilityRole="button">
        <Text style={[type.label, { color: colors.accent }]}>Returns</Text>
      </TouchableOpacity>
      <Text style={[type.caption, { color: colors.textMuted, marginTop: 8 }]}>help@faltu.app</Text>
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    item: { padding: 14, borderWidth: 1, marginBottom: 8 },
    qRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    link: { minHeight: MIN_TAP_TARGET, justifyContent: 'center' },
  });
}
