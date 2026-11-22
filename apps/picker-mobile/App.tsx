/**
 * Faltu Picker — the shop-floor work tool.
 *
 * Orient → find → verify → act → move. The home screen is a work queue, not a
 * dashboard, and the primary action of every screen sits in thumb reach.
 *
 * Role boundary: this app picks and packs the store's own orders. It does not
 * assign riders, price orders, decide substitutions policy, or move an order
 * beyond PICKING / PACKED — the server owns all of that.
 *
 * Run: pnpm --filter @faltu/picker-mobile start
 * Token: pnpm mint-token picker — or the Dev tab (POST /auth/dev-login)
 */
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import { useFaltuTheme } from '@faltu/web-tokens/rn';
import { usePicker, type Surface } from './src/hooks/usePicker';
import { floorJob } from './src/lib/picking';
import { devLogin } from './src/lib/dev-login';
import { LoginOtpError, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import { t } from './src/lib/strings';
import { ConfirmSheet } from './src/components/ConfirmSheet';
import { FreshnessBar } from './src/components/ui';
import { QueueScreen } from './src/screens/QueueScreen';
import { PickingScreen } from './src/screens/PickingScreen';
import { StockScreen } from './src/screens/StockScreen';
import { AlertsScreen } from './src/screens/AlertsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';

const API_BASE =
  (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';

/**
 * Beyond this the console caps and centres its column (tablet / handheld). A
 * picker scans while walking — a line stretched across a 900px screen is worse
 * to read, not better, so the cap stays phone-legible rather than filling width.
 */
const WIDE_AT = 768;
const MAX_COLUMN = 560;

const TABS: { key: Surface; icon: React.ComponentProps<typeof Feather>['name']; label: string }[] = [
  { key: 'queue', icon: 'layers', label: t('queue') },
  { key: 'stock', icon: 'list', label: t('stock') },
  { key: 'alerts', icon: 'bell', label: t('alerts') },
  { key: 'profile', icon: 'user', label: t('profile') },
];

export default function App() {
  // Insets are read via useSafeAreaInsets throughout — the provider must wrap
  // the whole tree or every screen throws on mount.
  return (
    <SafeAreaProvider>
      <PickerApp />
    </SafeAreaProvider>
  );
}

function PickerApp() {
  const theme = useFaltuTheme({ dark: true });
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { state, actions } = usePicker();
  const [tab, setTab] = useState<Surface>('queue');
  const [sessionToken, setSessionToken] = useState('');
  const [connectTab, setConnectTab] = useState<'phone' | 'token' | 'dev'>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpPhase, setOtpPhase] = useState<'phone' | 'otp'>('phone');
  const [devBusy, setDevBusy] = useState(false);
  const [devError, setDevError] = useState<string | null>(null);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);

  const wide = width >= WIDE_AT;

  useEffect(() => {
    if (tab !== 'queue') actions.loadSurface(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, state.connected]);

  const s = StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.bg },
    frame: { width: '100%', maxWidth: wide ? MAX_COLUMN : undefined, alignSelf: 'center' },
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
    storeName: { fontSize: 17, fontWeight: '800', color: theme.colors.text },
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
    tab: { flex: 1, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 2 },
    tabLabel: { fontSize: 11, fontWeight: '700' },
    // WCAG 1.4.1: selection must not be signalled by colour alone, so the
    // active tab also carries a weight change and a solid top marker.
    tabIndicator: { position: 'absolute', top: 0, left: '18%', right: '18%', height: 2, borderRadius: 1 },
    badge: {
      position: 'absolute',
      top: 8,
      right: '20%',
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
    connectTabs: { flexDirection: 'row', gap: 8, marginTop: theme.space.xs },
    connectTab: {
      flex: 1,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: theme.radius.md,
      // The inactive tab keeps a real border: with a transparent one it read as
      // disabled rather than unselected, and the Dev tab looked dead.
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
    },
    connectTabActive: {
      borderColor: theme.colors.borderStrong,
      backgroundColor: theme.colors.surface,
    },
    connectTabText: { fontSize: 14, fontWeight: '700' },
    error: { fontSize: 13, color: theme.colors.danger, lineHeight: 18 },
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

  /** Dev sign-in: mint a seed-picker opaque session token, then reuse the normal connect path. */
  const devSignIn = () => {
    setDevBusy(true);
    setDevError(null);
    devLogin(API_BASE)
      .then(actions.connect)
      .catch((e) => setDevError(e instanceof Error ? e.message : String(e)))
      .finally(() => setDevBusy(false));
  };

  if (!state.connected) {
    const tabs: { key: 'phone' | 'token' | 'dev'; label: string }[] = [
      { key: 'phone', label: t('phoneTab') },
      { key: 'token', label: t('tokenTab') },
      { key: 'dev', label: t('devTab') },
    ];
    return (
      <View style={s.root}>
        <StatusBar style="light" />
        <View style={[s.connectWrap, { paddingTop: insets.top }]}>
          <Feather name="box" size={38} color={theme.colors.accent} />
          <Text style={s.connectTitle}>{t('appTitle')}</Text>

          <View style={s.connectTabs} accessibilityRole="tablist">
            {tabs.map((tb) => {
              const active = connectTab === tb.key;
              return (
                <TouchableOpacity
                  key={tb.key}
                  style={[s.connectTab, active ? s.connectTabActive : null]}
                  activeOpacity={0.7}
                  onPress={() => setConnectTab(tb.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={tb.label}
                >
                  <Text style={[s.connectTabText, { color: active ? theme.colors.text : theme.colors.textMuted }]}>
                    {tb.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {connectTab === 'phone' ? (
            <>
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
                  placeholder="6-digit code"
                  keyboardType="number-pad"
                  maxLength={6}
                  autoComplete="sms-otp"
                  textContentType="oneTimeCode"
                  placeholderTextColor={theme.colors.textMuted}
                  accessibilityLabel={t('verifyOtp')}
                />
              ) : null}
              <TouchableOpacity
                style={[s.primaryBtn, { opacity: devBusy ? 0.5 : 1 }]}
                disabled={devBusy}
                onPress={() => {
                  setDevBusy(true);
                  setDevError(null);
                  const run = otpPhase === 'phone'
                    ? sendLoginOtp(API_BASE, phone).then(() => setOtpPhase('otp'))
                    : verifyLoginOtp(API_BASE, phone, otp, { acceptRoles: ['picker', 'packer'] }).then((session) => {
                        if (session.role !== 'picker' && session.role !== 'packer') {
                          throw new LoginOtpError(403, 'ROLE_MISMATCH', t('notFloorRole'));
                        }
                        if (!session.storeId) throw new LoginOtpError(403, 'UNASSIGNED_STORE', 'No store is assigned to this account');
                        return actions.connect(session.token);
                      });
                  void run.catch((e) => setDevError(e instanceof LoginOtpError ? e.message : String(e))).finally(() => setDevBusy(false));
                }}
                accessibilityRole="button"
                accessibilityLabel={otpPhase === 'phone' ? t('sendOtp') : t('verifyOtp')}
              >
                <Text style={s.primaryBtnText}>{devBusy ? t('devSigningIn') : otpPhase === 'phone' ? t('sendOtp') : t('verifyOtp')}</Text>
              </TouchableOpacity>
              {devError ? <Text style={s.error} accessibilityLiveRegion="polite">{devError}</Text> : null}
            </>
          ) : connectTab === 'token' ? (
            <>
              <Text style={s.connectHint}>{t('connectHint')}</Text>
              <TextInput
                style={s.input}
                multiline
                value={sessionToken}
                onChangeText={setSessionToken}
                placeholder="eyJ…"
                autoCapitalize="none"
                autoCorrect={false}
                placeholderTextColor={theme.colors.textMuted}
                accessibilityLabel={t('connectHint')}
              />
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
            </>
          ) : (
            <>
              <Text style={s.connectHint}>{t('devLoginHint')}</Text>
              <TouchableOpacity
                style={[s.primaryBtn, { opacity: devBusy ? 0.5 : 1 }]}
                activeOpacity={0.8}
                disabled={devBusy}
                onPress={devSignIn}
                accessibilityRole="button"
                accessibilityState={{ disabled: devBusy, busy: devBusy }}
                accessibilityLabel={t('devLoginAction')}
              >
                <Text style={s.primaryBtnText}>
                  {devBusy ? t('devSigningIn') : t('devLoginAction')}
                </Text>
              </TouchableOpacity>
              {devError ? (
                <Text style={s.error} accessibilityLiveRegion="polite">
                  {devError}
                </Text>
              ) : null}
            </>
          )}

          <Text style={s.muted}>{API_BASE}</Text>
        </View>
      </View>
    );
  }

  // An open order takes over the screen — the picker is inside one task.
  const openOrder = openOrderId ? state.orders.find((o) => String(o.id) === openOrderId) ?? null : null;

  // A valid-but-wrong-role token must not sit behind a half-empty queue.
  const roleRefusal = state.me == null && state.connected && state.errors.queue != null && state.nothingLoaded === false;
  if (roleRefusal) {
    return (
      <View style={s.root}>
        <StatusBar style="light" />
        <View style={[s.connectWrap, { paddingTop: insets.top }]}>
          <Feather name="alert-triangle" size={32} color={theme.colors.statusWarning} />
          <Text style={s.connectTitle}>{t('notFloorRole')}</Text>
          <Text style={s.connectHint}>{state.errors.queue}</Text>
          <TouchableOpacity
            style={s.primaryBtn}
            activeOpacity={0.8}
            onPress={actions.disconnect}
            accessibilityRole="button"
            accessibilityLabel={t('disconnect')}
          >
            <Text style={s.primaryBtnText}>{t('useAnotherAccount')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const toStart = state.orders.filter((o) => String(o.status) === 'STORE_ACCEPTED').length;
  const picking = state.orders.filter((o) => String(o.status) === 'PICKING').length;
  const unread = state.notifications.filter((n) => !n.read).length;

  return (
    <View style={s.root}>
      <StatusBar style="light" />

      <View style={[s.header, s.frame]}>
        <View style={s.headerTop}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.storeName} numberOfLines={1}>
              {floorJob(state.me?.role) === 'packer' ? t('packerTitle') : t('appTitle')}
              {' · '}
              {state.store?.name ?? t('storeLabel')}
            </Text>
            <Text style={s.sub} numberOfLines={1}>
              {floorJob(state.me?.role) === 'packer'
                ? `${t('picking')} ${picking}`
                : `${t('toStart')} ${toStart} · ${t('picking')} ${picking}`}
            </Text>
          </View>
          <View style={s.headerRight}>
            <TouchableOpacity
              style={s.iconBtn}
              onPress={actions.refresh}
              disabled={state.refreshing}
              accessibilityRole="button"
              accessibilityLabel={t('refresh')}
              accessibilityState={{ disabled: state.refreshing, busy: state.refreshing }}
            >
              <Feather
                name="refresh-cw"
                size={18}
                color={state.refreshing ? theme.colors.textMuted : theme.colors.textSecondary}
              />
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
        {openOrder ? (
          <PickingScreen order={openOrder} state={state} actions={actions} theme={theme} onBack={() => setOpenOrderId(null)} />
        ) : tab === 'queue' ? (
          <QueueScreen state={state} actions={actions} theme={theme} onOpen={setOpenOrderId} onBlocked={setOpenOrderId} />
        ) : tab === 'stock' ? (
          <StockScreen state={state} actions={actions} theme={theme} />
        ) : tab === 'alerts' ? (
          <AlertsScreen state={state} actions={actions} theme={theme} />
        ) : (
          <ProfileScreen state={state} theme={theme} />
        )}
      </View>

      {/* Tabs stay hidden while an order is open so the task owns the screen. */}
      {!openOrder ? (
        <View style={[s.tabBar, s.frame]} accessibilityRole="tablist">
          {TABS.map((tb) => {
            const active = tab === tb.key;
            const color = active ? theme.colors.accent : theme.colors.textMuted;
            const badge = tb.key === 'queue' ? toStart + picking : tb.key === 'alerts' ? unread : 0;
            return (
              <TouchableOpacity
                key={tb.key}
                style={s.tab}
                activeOpacity={0.7}
                onPress={() => setTab(tb.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${tb.label}${badge > 0 ? `, ${badge} needing work` : ''}`}
              >
                {active ? <View style={[s.tabIndicator, { backgroundColor: theme.colors.accent }]} /> : null}
                <Feather name={tb.icon} size={20} color={color} />
                <Text style={[s.tabLabel, { color, fontWeight: active ? '800' : '600' }]} numberOfLines={1}>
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
      ) : null}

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
