/**
 * Faltu Partner — merchant operations console.
 *
 * Open → know what is happening → know what needs attention → act → confirm →
 * continue working.
 *
 * Role boundary: this console is the merchant's own store. It accepts orders
 * and manages stock. Picking, packing and rider assignment belong to the
 * Picker, Kitchen and Dispatch surfaces; platform-wide control belongs to
 * Admin. The header states the store so data is never ambiguous.
 *
 * Run: pnpm --filter @faltu/partner-mobile start
 * Token: pnpm mint-token partner
 */
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import { useFaltuTheme } from '@faltu/web-tokens/rn';
import { usePartner, type Surface } from './src/hooks/usePartner';
import { t } from './src/lib/strings';
import { ConfirmSheet } from './src/components/ConfirmSheet';
import { FreshnessBar } from './src/components/ui';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { MenuScreen } from './src/screens/MenuScreen';
import { AnalyticsScreen } from './src/screens/AnalyticsScreen';
import { AccountScreen } from './src/screens/AccountScreen';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';

/** Beyond this the console widens its content column (tablet / landscape). */
const WIDE_AT = 768;

type TabKey = Surface | 'home' | 'analytics';

const TABS: { key: TabKey; icon: React.ComponentProps<typeof Feather>['name']; label: string }[] = [
  { key: 'home', icon: 'home', label: t('home') },
  { key: 'orders', icon: 'package', label: t('orders') },
  { key: 'menu', icon: 'list', label: t('menu') },
  { key: 'analytics', icon: 'bar-chart-2', label: t('analytics') },
  { key: 'account', icon: 'user', label: t('account') },
];

export default function App() {
  // Insets are read via useSafeAreaInsets throughout — the provider must wrap
  // the whole tree or every screen throws on mount.
  return (
    <SafeAreaProvider>
      <PartnerConsole />
    </SafeAreaProvider>
  );
}

function PartnerConsole() {
  const theme = useFaltuTheme({ dark: true });
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { state, actions } = usePartner();
  const [tab, setTab] = useState<TabKey>('home');
  const [jwt, setJwt] = useState('');
  const [focusOrderId, setFocusOrderId] = useState<string | null>(null);

  const wide = width >= WIDE_AT;

  // Orders, catalogue and stock arrive in one reconciliation; opening a surface
  // refreshes it so the merchant never acts on a stale screen.
  useEffect(() => {
    if (tab !== 'home') actions.loadSurface(tab === 'analytics' ? 'orders' : tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, state.connected]);

  const s = StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.bg },
    frame: { width: '100%', maxWidth: wide ? 1100 : undefined, alignSelf: 'center' },
    header: {
      paddingHorizontal: theme.space.md,
      paddingTop: insets.top + theme.space.xs,
      paddingBottom: theme.space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border,
      backgroundColor: theme.colors.bgRaised,
      gap: theme.space.xs,
    },
    headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    storeName: { fontSize: 19, fontWeight: '800', color: theme.colors.text },
    sub: { fontSize: 11, color: theme.colors.textMuted, marginTop: 2 },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    content: { flex: 1, paddingHorizontal: theme.space.md, paddingTop: theme.space.xs },
    tabBar: {
      flexDirection: 'row',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      paddingBottom: insets.bottom,
    },
    tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 },
    tabLabel: { fontSize: 10, fontWeight: '700' },
    badge: {
      position: 'absolute',
      top: 6,
      right: '18%',
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: theme.colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    badgeText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
    connectWrap: {
      flex: 1,
      justifyContent: 'center',
      padding: theme.space.lg,
      gap: theme.space.sm,
      maxWidth: 560,
      width: '100%',
      alignSelf: 'center',
    },
    connectTitle: { fontSize: 26, fontWeight: '800', color: theme.colors.text },
    connectHint: { fontSize: 14, color: theme.colors.textMuted, lineHeight: 20 },
    input: {
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      borderRadius: theme.radius.md,
      padding: theme.space.sm,
      minHeight: 88,
      backgroundColor: theme.colors.surface,
      color: theme.colors.text,
      fontSize: 13,
    },
    primaryBtn: {
      minHeight: 52,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.accent,
      borderRadius: theme.radius.md,
    },
    primaryBtnText: { color: theme.colors.textOnAccent, fontSize: 16, fontWeight: '800' },
    muted: { fontSize: 12, color: theme.colors.textMuted },
  });

  if (!state.hydrated) {
    return (
      <View style={s.root}>
        <StatusBar style="light" />
      </View>
    );
  }

  if (!state.connected) {
    return (
      <View style={s.root}>
        <StatusBar style="light" />
        <View style={[s.connectWrap, { paddingTop: insets.top }]}>
          <Feather name="shopping-bag" size={38} color={theme.colors.accent} />
          <Text style={s.connectTitle}>{t('appTitle')}</Text>
          <Text style={s.connectHint}>{t('connectHint')}</Text>
          <TextInput
            style={s.input}
            multiline
            value={jwt}
            onChangeText={setJwt}
            placeholder="eyJ…"
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={theme.colors.textMuted}
            accessibilityLabel={t('connectHint')}
          />
          <TouchableOpacity
            style={[s.primaryBtn, { opacity: jwt.trim() ? 1 : 0.5 }]}
            activeOpacity={0.8}
            disabled={!jwt.trim()}
            onPress={() => actions.connect(jwt)}
            accessibilityRole="button"
            accessibilityState={{ disabled: !jwt.trim() }}
            accessibilityLabel={t('connectAction')}
          >
            <Text style={s.primaryBtnText}>{t('connectAction')}</Text>
          </TouchableOpacity>
          <Text style={s.muted}>{API_BASE}</Text>
        </View>
      </View>
    );
  }

  const awaiting = state.orders.filter((o) => String(o.status) === 'PAYMENT_CONFIRMED').length;
  const returns = state.orders.filter((o) => String(o.status) === 'RETURN_REQUESTED').length;
  const orderBadge = awaiting + returns;

  return (
    <View style={s.root}>
      <StatusBar style="light" />

      <View style={[s.header, s.frame]}>
        <View style={s.headerTop}>
          <View style={styles.headerStore}>
            <Text style={s.storeName} numberOfLines={1}>
              {state.store?.name ?? t('storeLabel')}
            </Text>
            <Text style={s.sub} numberOfLines={1}>
              {state.store?.location ?? '—'}
            </Text>
          </View>
          <View style={s.headerRight}>
            <TouchableOpacity
              style={s.iconBtn}
              onPress={actions.refresh}
              disabled={state.refreshing}
              accessibilityRole="button"
              accessibilityLabel={t('refresh')}
              accessibilityState={{ busy: state.refreshing }}
            >
              <Feather name="refresh-cw" size={18} color={theme.colors.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity
              style={s.iconBtn}
              onPress={actions.disconnect}
              accessibilityRole="button"
              accessibilityLabel={t('disconnect')}
            >
              <Feather name="log-out" size={18} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>

        <FreshnessBar
          state={state.freshness}
          lastLoadedAt={state.lastLoadedAt}
          theme={theme}
          onRefresh={actions.refresh}
          refreshing={state.refreshing}
        />
      </View>

      <View style={[s.content, s.frame]}>
        {tab === 'home' ? (
          <DashboardScreen
            state={state}
            actions={actions}
            theme={theme}
            onNavigate={(surface, orderId) => {
              if (orderId) setFocusOrderId(orderId);
              setTab(surface);
            }}
          />
        ) : tab === 'orders' ? (
          <OrdersScreen
            state={state}
            actions={actions}
            theme={theme}
            wide={wide}
            focusOrderId={focusOrderId}
            onFocusHandled={() => setFocusOrderId(null)}
          />
        ) : tab === 'menu' ? (
          <MenuScreen state={state} actions={actions} theme={theme} />
        ) : tab === 'analytics' ? (
          <AnalyticsScreen state={state} theme={theme} />
        ) : (
          <AccountScreen state={state} theme={theme} />
        )}
      </View>

      <View style={[s.tabBar, s.frame]} accessibilityRole="tablist">
        {TABS.map((tb) => {
          const active = tab === tb.key;
          const color = active ? theme.colors.accent : theme.colors.textMuted;
          const badge = tb.key === 'orders' ? orderBadge : 0;
          return (
            <TouchableOpacity
              key={tb.key}
              style={s.tab}
              activeOpacity={0.7}
              onPress={() => setTab(tb.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${tb.label}${badge > 0 ? `, ${badge} needing attention` : ''}`}
            >
              <Feather name={tb.icon} size={19} color={color} />
              <Text style={[s.tabLabel, { color }]} numberOfLines={1}>
                {tb.label}
              </Text>
              {badge > 0 ? (
                <View style={s.badge}>
                  <Text style={s.badgeText}>{badge > 99 ? '99+' : badge}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Root-level confirmation: no screen can mutate without passing here. */}
      <ConfirmSheet
        visible={state.confirmation != null}
        impact={state.confirmation?.impact ?? null}
        target={state.confirmation?.target ?? null}
        busy={state.confirmBusy}
        outcome={state.confirmOutcome}
        theme={theme}
        onConfirm={actions.confirm}
        onClose={actions.dismissConfirmation}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  headerStore: { flex: 1, minWidth: 0 },
});
