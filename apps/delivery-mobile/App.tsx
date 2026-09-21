/**
 * Faltu Rider — the delivery work tool.
 *
 * See → understand → act → confirm. The active delivery owns the screen; every
 * primary action is pinned in thumb reach; nothing claims a server state the
 * server has not confirmed.
 *
 * Role boundary: this app records the delivery transitions the rider role owns
 * (PICKED_UP, IN_TRANSIT, DELIVERED, FAILED_DELIVERY, RETURNED, RE_ATTEMPT). It
 * does not price orders, assign riders, collect COD, capture proof of delivery
 * or compute payouts.
 *
 * Run: pnpm --filter @faltu/delivery-mobile start
 * Token: pnpm mint-token rider
 */
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import { useFaltuTheme } from '@faltu/web-tokens/rn';
import { useRider, type Surface } from './src/hooks/useRider';
import { isActiveDelivery } from './src/lib/delivery';
import { locationRecovery } from './src/lib/location';
import { t } from './src/lib/strings';
import { ConfirmSheet } from './src/components/ConfirmSheet';
import { FreshnessBar, LocationBar } from './src/components/ui';
import { HomeScreen } from './src/screens/HomeScreen';
import { OffersScreen } from './src/screens/OffersScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { AlertsScreen } from './src/screens/AlertsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';

/** Beyond this the console widens its content column (tablet / car mount). */
const WIDE_AT = 768;

const TABS: { key: Surface; icon: React.ComponentProps<typeof Feather>['name']; label: string }[] = [
  { key: 'home', icon: 'navigation', label: t('delivery') },
  { key: 'offers', icon: 'bell', label: t('offers') },
  { key: 'history', icon: 'clipboard', label: t('history') },
  { key: 'alerts', icon: 'inbox', label: t('alerts') },
  { key: 'profile', icon: 'user', label: t('profile') },
];

export default function App() {
  // Insets are read via useSafeAreaInsets throughout — the provider must wrap
  // the whole tree or every screen throws on mount.
  return (
    <SafeAreaProvider>
      <RiderApp />
    </SafeAreaProvider>
  );
}

function RiderApp() {
  const theme = useFaltuTheme({ dark: true });
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { state, actions } = useRider();
  const [tab, setTab] = useState<Surface>('home');
  const [jwt, setJwt] = useState('');

  const wide = width >= WIDE_AT;

  useEffect(() => {
    if (tab !== 'home') actions.loadSurface(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, state.connected]);

  const s = StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.bg },
    frame: { width: '100%', maxWidth: wide ? 720 : undefined, alignSelf: 'center' },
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
    title: { fontSize: 17, fontWeight: '800', color: theme.colors.text },
    sub: { fontSize: 11, color: theme.colors.textMuted, marginTop: 2 },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    iconBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    content: { flex: 1, paddingHorizontal: theme.space.md, paddingTop: theme.space.xs },
    tabBar: {
      flexDirection: 'row',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      paddingBottom: insets.bottom,
    },
    tab: { flex: 1, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 2 },
    tabLabel: { fontSize: 11, fontWeight: '700' },
    badge: {
      position: 'absolute',
      top: 8,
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
    connectWrap: { flex: 1, justifyContent: 'center', padding: theme.space.lg, gap: theme.space.sm, maxWidth: 560, width: '100%', alignSelf: 'center' },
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
    primaryBtn: { minHeight: 56, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.accent, borderRadius: theme.radius.md },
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
          <Feather name="truck" size={38} color={theme.colors.accent} />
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

  const active = state.myOrders.find((o) => isActiveDelivery(String(o.status))) ?? null;
  const openOffers = state.offers.length;
  const unread = state.notifications.filter((n) => !n.read).length;
  const recovery = locationRecovery(state.location.state);

  /**
   * One-tap external navigation. The delivery carries no coordinates, so this
   * opens a map search for the address rather than pretending to route.
   */
  const openMaps = (query: string) => {
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    void Linking.openURL(url).catch(() => undefined);
  };

  return (
    <View style={s.root}>
      <StatusBar style="light" />

      <View style={[s.header, s.frame]}>
        <View style={s.headerTop}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.title}>{t('appTitle')}</Text>
            <Text style={s.sub} numberOfLines={1}>
              {active
                ? `${t('activeDelivery')} · ${String(active.id).slice(0, 6).toUpperCase()}`
                : state.availability === 'online'
                  ? t('acceptingDeliveries')
                  : t('notAccepting')}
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
          </View>
        </View>

        <FreshnessBar
          state={state.freshness}
          lastLoadedAt={state.lastLoadedAt}
          theme={theme}
          onRefresh={actions.refresh}
          refreshing={state.refreshing}
        />

        <LocationBar
          state={state.location.state}
          fix={state.location.fix}
          lastPingAt={state.location.lastPingAt}
          theme={theme}
          recovery={recovery}
          onRecover={recovery === 'enable' ? actions.enableLocation : actions.refreshFix}
        />
      </View>

      <View style={[s.content, s.frame]}>
        {tab === 'home' ? (
          <HomeScreen state={state} actions={actions} theme={theme} onOpenMaps={openMaps} />
        ) : tab === 'offers' ? (
          <OffersScreen state={state} actions={actions} theme={theme} />
        ) : tab === 'history' ? (
          <HistoryScreen state={state} theme={theme} />
        ) : tab === 'alerts' ? (
          <AlertsScreen state={state} theme={theme} />
        ) : (
          <ProfileScreen state={state} actions={actions} theme={theme} />
        )}
      </View>

      <View style={[s.tabBar, s.frame]} accessibilityRole="tablist">
        {TABS.map((tb) => {
          const activeTab = tab === tb.key;
          const color = activeTab ? theme.colors.accent : theme.colors.textMuted;
          const badge =
            tb.key === 'offers' ? openOffers : tb.key === 'alerts' ? unread : tb.key === 'home' && active ? 1 : 0;
          return (
            <TouchableOpacity
              key={tb.key}
              style={s.tab}
              activeOpacity={0.7}
              onPress={() => setTab(tb.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab }}
              accessibilityLabel={`${tb.label}${badge > 0 ? `, ${badge} waiting` : ''}`}
            >
              <Feather name={tb.icon} size={20} color={color} />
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
