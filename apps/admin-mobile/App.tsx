/**
 * Faltu Admin — system-wide control plane.
 *
 * Observe → understand → investigate → decide → act → verify → audit.
 *
 * Scope: platform administration, operations and configuration. Single-facility
 * operations belong to Manager, owned-store management to Partner, and ticket
 * lookup to Support — this console states its GLOBAL scope rather than blurring
 * those boundaries.
 *
 * Run: pnpm --filter @faltu/admin-mobile start
 * Token: pnpm mint-token admin
 */
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import { useFaltuTheme } from '@faltu/web-tokens/rn';
import { useAdmin, type Surface } from './src/hooks/useAdmin';
import { LoginOtpError, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import { t } from './src/lib/strings';
import { ConfirmSheet } from './src/components/ConfirmSheet';
import { FreshnessBar, ScopeBadge } from './src/components/ui';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { DispatchScreen } from './src/screens/DispatchScreen';
import { ConfigScreen } from './src/screens/ConfigScreen';
import { OpsScreen } from './src/screens/OpsScreen';
import { SystemScreen } from './src/screens/SystemScreen';

const API_BASE =
  (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';

/** Beyond this the console widens its content column (tablet / landscape). */
const WIDE_AT = 768;

const TABS: {
  key: Surface | 'home';
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
}[] = [
  { key: 'home', icon: 'activity', label: 'Home' },
  { key: 'orders', icon: 'package', label: t('orders') },
  { key: 'dispatch', icon: 'truck', label: t('dispatch') },
  { key: 'config', icon: 'sliders', label: t('config') },
  { key: 'ops', icon: 'inbox', label: t('ops') },
  { key: 'system', icon: 'server', label: t('system') },
];

export default function App() {
  // Insets are read via useSafeAreaInsets throughout — the provider must wrap
  // the whole tree or every screen throws on mount.
  return (
    <SafeAreaProvider>
      <AdminConsole />
    </SafeAreaProvider>
  );
}

function AdminConsole() {
  const theme = useFaltuTheme({ dark: true });
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { state, actions } = useAdmin();
  const [tab, setTab] = useState<Surface | 'home'>('home');
  const [sessionToken, setSessionToken] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpPhase, setOtpPhase] = useState<'phone' | 'otp'>('phone');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  // Set when an incident drills into a specific order, so the Orders screen
  // opens onto it instead of dropping the admin at an unfiltered list.
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);

  const wide = width >= WIDE_AT;

  // Load a surface's data the first time it is opened — a slow subsystem must
  // never block the console's first useful screen.
  useEffect(() => {
    if (tab !== 'home' && tab !== 'orders' && tab !== 'ops') actions.loadSurface(tab);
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
    title: { fontSize: 20, fontWeight: '800', color: theme.colors.text, letterSpacing: 0.3 },
    sub: { fontSize: 11, color: theme.colors.textMuted, fontVariant: ['tabular-nums'], marginTop: 2 },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    content: {
      flex: 1,
      paddingHorizontal: theme.space.md,
      paddingTop: theme.space.xs,
    },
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
          <Feather name="shield" size={38} color={theme.colors.accent} />
          <Text style={s.connectTitle}>{t('appTitle')}</Text>
          <Text style={s.connectHint}>{t('phoneHint')}</Text>
          <TextInput
            style={s.input}
            value={phone}
            onChangeText={(v: string) => { setPhone(v.replace(/\D/g, '').slice(0, 10)); if (otpPhase === 'otp') setOtpPhase('phone'); }}
            placeholder="+91"
            keyboardType="phone-pad"
            maxLength={10}
            autoComplete="tel"
            placeholderTextColor={theme.colors.textMuted}
            accessibilityLabel={t('phoneHint')}
          />
          {otpPhase === 'otp' ? (
            <TextInput
              style={s.input}
              value={otp}
              onChangeText={(v: string) => setOtp(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              placeholder="6-digit code"
              placeholderTextColor={theme.colors.textMuted}
              accessibilityLabel={t('verifyOtp')}
            />
          ) : null}
          <TouchableOpacity
            style={[s.primaryBtn, { opacity: authBusy ? 0.5 : 1 }]}
            disabled={authBusy}
            onPress={() => {
              setAuthBusy(true);
              setAuthError('');
              const run = otpPhase === 'phone'
                ? sendLoginOtp(API_BASE, phone, { role: 'admin' }).then(() => setOtpPhase('otp'))
                : verifyLoginOtp(API_BASE, phone, otp, { role: 'admin' }).then((session) => {
                    if (session.role !== 'admin') throw new LoginOtpError(403, 'ROLE_MISMATCH', 'This phone is not an admin account');
                    actions.connect(session.token);
                  });
              void run.catch((e) => setAuthError(e instanceof LoginOtpError ? e.message : 'Sign-in failed')).finally(() => setAuthBusy(false));
            }}
            accessibilityRole="button"
            accessibilityLabel={otpPhase === 'phone' ? t('sendOtp') : t('verifyOtp')}
          >
            <Text style={s.primaryBtnText}>{authBusy ? t('loading') : otpPhase === 'phone' ? t('sendOtp') : t('verifyOtp')}</Text>
          </TouchableOpacity>
          {authError ? <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.danger }}>{authError}</Text> : null}
          <TouchableOpacity onPress={() => setShowPaste((v) => !v)} accessibilityRole="button" accessibilityLabel={t('pasteToken')}>
            <Text style={s.muted}>{t('pasteToken')}</Text>
          </TouchableOpacity>
          {showPaste ? <TextInput
            style={s.input}
            multiline
            value={sessionToken}
            onChangeText={setSessionToken}
            placeholder="pnpm mint-token admin"
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={theme.colors.textMuted}
            accessibilityLabel={t('connectHint')}
          /> : null}
          <TouchableOpacity
            style={[s.primaryBtn, { opacity: sessionToken.trim() ? 1 : 0.5 }]}
            activeOpacity={0.8}
            disabled={!sessionToken.trim()}
            onPress={() => actions.connect(sessionToken)}
            accessibilityRole="button"
            accessibilityState={{ disabled: !sessionToken.trim() }}
            accessibilityLabel={t('connectAction')}
          >
            <Text style={s.primaryBtnText}>{t('connectAction')}</Text>
          </TouchableOpacity>
          <Text style={s.muted}>{API_BASE}</Text>
        </View>
      </View>
    );
  }

  const criticalCount = state.health.counts.CRITICAL;
  const pendingReturns = state.returns.filter((r) => String(r.status) === 'PENDING').length;

  return (
    <View style={s.root}>
      <StatusBar style="light" />

      <View style={[s.header, s.frame]}>
        <View style={s.headerTop}>
          <View>
            <Text style={s.title}>{t('appTitle')}</Text>
            <Text style={s.sub}>
              {state.me?.role ?? '—'} · {state.me?.sub ? `${String(state.me.sub).slice(0, 8)}…` : '—'}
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

        <View style={s.headerRight}>
          <ScopeBadge scope="GLOBAL" theme={theme} />
          <FreshnessBar
            state={state.freshness}
            lastLoadedAt={state.lastLoadedAt}
            theme={theme}
            onRefresh={actions.refresh}
            refreshing={state.refreshing}
          />
        </View>
      </View>

      <View style={[s.content, s.frame]}>
        {tab === 'home' ? (
          <DashboardScreen
            state={state}
            actions={actions}
            theme={theme}
            onNavigate={setTab}
            onOpenOrder={(orderId) => {
              setPendingOrderId(orderId);
              setTab('orders');
            }}
          />
        ) : tab === 'orders' ? (
          <OrdersScreen state={state} actions={actions} theme={theme} initialOrderId={pendingOrderId} />
        ) : tab === 'dispatch' ? (
          <DispatchScreen state={state} actions={actions} theme={theme} />
        ) : tab === 'config' ? (
          <ConfigScreen state={state} actions={actions} theme={theme} />
        ) : tab === 'ops' ? (
          <OpsScreen state={state} actions={actions} theme={theme} />
        ) : (
          <SystemScreen state={state} actions={actions} theme={theme} />
        )}
      </View>

      <View style={[s.tabBar, s.frame]} accessibilityRole="tablist">
        {TABS.map((tb) => {
          const active = tab === tb.key;
          const color = active ? theme.colors.accent : theme.colors.textMuted;
          const badge =
            tb.key === 'home' ? criticalCount : tb.key === 'ops' ? pendingReturns : 0;
          return (
            <TouchableOpacity
              key={tb.key}
              style={s.tab}
              activeOpacity={0.7}
              onPress={() => setTab(tb.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${tb.label}${badge > 0 ? `, ${badge} requiring attention` : ''}`}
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
