/**
 * Faltu Kitchen — KDS shell.
 *
 * New order → Review → Prepare → Monitor → Ready → Handoff.
 * Tabs: Board · Stock · Alerts. Dark-first (kitchen glare), one primary action
 * per order, freshness always visible, nothing colour-only.
 *
 * Run: pnpm --filter @faltu/kitchen-mobile start
 * Token: paste JWT from `pnpm mint-token kitchen` (dev only).
 */
import { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import { useFaltuTheme } from '@faltu/web-tokens/rn';
import { useKitchen, type Surface } from './src/hooks/useKitchen';
import { t, type Lang } from './src/lib/strings';
import { ConnectionBar } from './src/components/ConnectionBar';
import { BoardScreen } from './src/screens/BoardScreen';
import { InventoryScreen } from './src/screens/InventoryScreen';
import { AlertsScreen } from './src/screens/AlertsScreen';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';

/** Beyond this the board switches to side-by-side lanes instead of one column. */
const WIDE_AT = 768;

const TABS: { key: Surface; icon: React.ComponentProps<typeof Feather>['name']; labelKey: 'board' | 'inventory' | 'alerts' }[] = [
  { key: 'board', icon: 'clipboard', labelKey: 'board' },
  { key: 'inventory', icon: 'package', labelKey: 'inventory' },
  { key: 'alerts', icon: 'bell', labelKey: 'alerts' },
];

export default function App() {
  // Insets are read via useSafeAreaInsets throughout — the provider must wrap
  // the whole tree or every screen throws on mount.
  return (
    <SafeAreaProvider>
      <Kitchen />
    </SafeAreaProvider>
  );
}

function Kitchen() {
  const theme = useFaltuTheme({ dark: true });
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { state, actions } = useKitchen();
  const [tab, setTab] = useState<Surface>('board');
  const [jwt, setJwt] = useState('');

  const lang: Lang = state.lang;
  const wide = width >= WIDE_AT;

  const s = StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.bg },
    content: {
      flex: 1,
      paddingHorizontal: theme.space.md,
      paddingTop: theme.space.xs,
      width: '100%',
      maxWidth: wide ? 1400 : undefined,
      alignSelf: 'center',
    },
    header: {
      paddingHorizontal: theme.space.md,
      paddingTop: insets.top + theme.space.xs,
      paddingBottom: theme.space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border,
      backgroundColor: theme.colors.bgRaised,
      gap: theme.space.xs,
      width: '100%',
      maxWidth: wide ? 1400 : undefined,
      alignSelf: 'center',
    },
    headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    title: { fontSize: 20, fontWeight: '800', color: theme.colors.text, letterSpacing: 0.3 },
    storeLine: { fontSize: 11, color: theme.colors.textMuted, fontVariant: ['tabular-nums'] },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    iconBtn: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: theme.radius.sm,
    },
    langText: { fontSize: 13, fontWeight: '800', color: theme.colors.textSecondary },
    tabBar: {
      flexDirection: 'row',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      paddingBottom: insets.bottom,
    },
    tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 },
    tabLabel: { fontSize: 11, fontWeight: '700' },
    badge: {
      position: 'absolute',
      top: 6,
      right: '22%',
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
      alignSelf: 'center',
      width: '100%',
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

  // Hold the gate until saved settings are restored — never flash the connect
  // screen at a kitchen that is already signed in.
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
          <Feather name="zap" size={40} color={theme.colors.accent} />
          <Text style={s.connectTitle}>{t('appTitle', lang)}</Text>
          <Text style={s.connectHint}>{t('connectHint', lang)}</Text>
          <TextInput
            style={s.input}
            multiline
            value={jwt}
            onChangeText={setJwt}
            placeholder="pnpm mint-token kitchen"
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={theme.colors.textMuted}
            accessibilityLabel={t('connectHint', lang)}
          />
          <TouchableOpacity
            style={[s.primaryBtn, { opacity: jwt.trim() ? 1 : 0.5 }]}
            activeOpacity={0.8}
            disabled={!jwt.trim()}
            onPress={() => actions.connect(jwt)}
            accessibilityRole="button"
            accessibilityState={{ disabled: !jwt.trim() }}
            accessibilityLabel={t('connectAction', lang)}
          >
            <Text style={s.primaryBtnText}>{t('connectAction', lang)}</Text>
          </TouchableOpacity>
          <Text style={s.muted}>{API_BASE}</Text>
          <TouchableOpacity
            onPress={() => actions.setLang(lang === 'en' ? 'hi' : 'en')}
            style={s.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Switch language"
          >
            <Text style={s.langText}>{lang === 'en' ? 'EN' : 'हि'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const alertsBadge = state.unreadCount;
  const stockBadge = state.lowStockCount;

  return (
    <View style={s.root}>
      <StatusBar style="light" />

      <View style={s.header}>
        <View style={s.headerTop}>
          <View>
            <Text style={s.title}>{t('appTitle', lang)}</Text>
            <Text style={s.storeLine}>
              {state.me?.role ?? '—'} · {state.storeId ? `${state.storeId.slice(0, 8)}…` : '—'}
            </Text>
          </View>
          <View style={s.headerRight}>
            <TouchableOpacity
              style={s.iconBtn}
              onPress={() => actions.setSoundOn(!state.soundOn)}
              accessibilityRole="button"
              accessibilityState={{ selected: state.soundOn }}
              accessibilityLabel={state.soundOn ? t('mute', lang) : t('unmute', lang)}
            >
              <Feather
                name={state.soundOn ? 'volume-2' : 'volume-x'}
                size={18}
                color={state.soundOn ? theme.colors.accent : theme.colors.textMuted}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={s.iconBtn}
              onPress={() => actions.setLang(lang === 'en' ? 'hi' : 'en')}
              accessibilityRole="button"
              accessibilityLabel="Switch language"
            >
              <Text style={s.langText}>{lang === 'en' ? 'EN' : 'हि'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.iconBtn}
              onPress={actions.disconnect}
              accessibilityRole="button"
              accessibilityLabel="Disconnect"
            >
              <Feather name="log-out" size={18} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>

        <ConnectionBar
          state={state.connection}
          lastLoadedAt={state.lastLoadedAt}
          theme={theme}
          lang={lang}
          onRefresh={actions.refresh}
          refreshing={state.refreshing}
        />
      </View>

      <View style={s.content}>
        {tab === 'board' ? (
          <BoardScreen state={state} actions={actions} theme={theme} lang={lang} wide={wide} />
        ) : tab === 'inventory' ? (
          <InventoryScreen state={state} actions={actions} theme={theme} lang={lang} />
        ) : (
          <AlertsScreen state={state} actions={actions} theme={theme} lang={lang} />
        )}
      </View>

      <View style={s.tabBar} accessibilityRole="tablist">
        {TABS.map((tb) => {
          const active = tab === tb.key;
          const color = active ? theme.colors.accent : theme.colors.textMuted;
          const badge = tb.key === 'alerts' ? alertsBadge : tb.key === 'inventory' ? stockBadge : 0;
          return (
            <TouchableOpacity
              key={tb.key}
              style={s.tab}
              activeOpacity={0.7}
              onPress={() => setTab(tb.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${t(tb.labelKey, lang)}${badge ? `, ${badge}` : ''}`}
            >
              <Feather name={tb.icon} size={20} color={color} />
              <Text style={[s.tabLabel, { color }]}>{t(tb.labelKey, lang)}</Text>
              {badge > 0 ? (
                <View style={s.badge}>
                  <Text style={s.badgeText}>{badge > 99 ? '99+' : badge}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {state.refreshing && state.lastLoadedAt == null ? (
        <ActivityIndicator style={{ position: 'absolute', top: insets.top + 8, right: 16 }} color={theme.colors.accent} />
      ) : null}
    </View>
  );
}
