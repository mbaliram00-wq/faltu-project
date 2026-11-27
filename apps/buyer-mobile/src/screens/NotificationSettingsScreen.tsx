/**
 * NotificationSettingsScreen — where notifications are controlled.
 *
 * Two separate things, deliberately not conflated:
 * 1. App preference (server) — which channels Faltu may use.
 * 2. Device permission (OS) — whether the OS lets the app show anything.
 * A channel can be on while the OS blocks everything; both must be legible.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, Linking } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { errorMessage } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { getApiClient } from '../infrastructure/apiClient';
import { useNotifications } from '../state/NotificationProvider';
import { SettingsRow, SettingsGroup } from '../components/SettingsRow';
import { ScreenHeader } from '../components/ScreenHeader';
import { SkeletonView } from '../components/SkeletonView';
import { EmptyStateView } from '../components/EmptyStateView';
import { AppButton } from '../components/AppButton';
import { DialogModal } from '../components/DialogModal';
import { toast } from '../components/ToastContainer';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { maxContentWidth } from '../theme/adaptive';
import { useLocale } from '../i18n/LocaleProvider';

type Prefs = { push: boolean; sms: boolean; email: boolean; quietStart: string | null; quietEnd: string | null }; // eslint-disable-line @typescript-eslint/consistent-type-definitions
type Channel = 'push' | 'sms' | 'email';

/** Read the common permission status without relying on incomplete SDK typings. */
function normalizeDevicePermissionStatus(response: unknown): Notifications.PermissionStatus {
  if (typeof response !== 'object' || response === null || !('status' in response)) {
    return Notifications.PermissionStatus.UNDETERMINED;
  }

  const status = response.status;
  if (
    status === Notifications.PermissionStatus.GRANTED ||
    status === Notifications.PermissionStatus.DENIED ||
    status === Notifications.PermissionStatus.UNDETERMINED
  ) {
    return status;
  }

  return Notifications.PermissionStatus.UNDETERMINED;
}

async function readDevicePermissionStatus(): Promise<Notifications.PermissionStatus> {
  return normalizeDevicePermissionStatus(await Notifications.getPermissionsAsync());
}

const CHANNELS: { key: Channel; label: string; description: string }[] = [
  { key: 'push', label: 'Push', description: 'Order and delivery alerts on this device' },
  { key: 'sms', label: 'SMS', description: 'Text messages for delivery and payment updates' },
  { key: 'email', label: 'Email', description: 'Receipts and support replies' },
];

/** Quiet-hour presets: no picker dependency, and every option is reversible. */
const QUIET_PRESETS: { key: string; start: string | null; end: string | null }[] = [
  { key: 'quietOff', start: null, end: null },
  { key: 'quietNight', start: '22:00', end: '07:00' },
  { key: 'quietAfternoon', start: '13:00', end: '16:00' },
];

export function NotificationSettingsScreen() {
  const { token } = useAuth();
  const [scope, setScope] = useState({ token, revision: 0 });
  if (scope.token !== token) {
    setScope({ token, revision: scope.revision + 1 });
    return null;
  }
  return <NotificationSettingsContent key={scope.revision} signedIn={Boolean(token)} />;
}

function NotificationSettingsContent({ signedIn }: { signedIn: boolean }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const { permissionStatus, requestPermission } = useNotifications();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deviceStatus, setDeviceStatus] = useState<Notifications.PermissionStatus | null>(null);
  const [quietOpen, setQuietOpen] = useState(false);
  const [busyChannel, setBusyChannel] = useState<Channel | null>(null);
  const [savingQuiet, setSavingQuiet] = useState(false);
  // State disables controls after rendering; the ref serializes same-tick writes.
  const preferenceWritePending = useRef(false);
  const [permissionFailed, setPermissionFailed] = useState(false);
  const lifecycle = useRef({ active: false, generation: 0, readSequence: 0, permissionSequence: 0 });
  useLayoutEffect(() => {
    const scope = lifecycle.current;
    scope.active = true;
    return () => {
      scope.active = false;
      scope.generation += 1;
      preferenceWritePending.current = false;
    };
  }, []);
  const recheckPermission = useCallback(async () => {
    const scope = lifecycle.current;
    if (!scope.active) return;
    const owner = scope.generation;
    const request = ++scope.permissionSequence;
    const current = () => scope.active && owner === scope.generation && request === scope.permissionSequence;
    setPermissionFailed(false);
    try {
      const status = await readDevicePermissionStatus();
      if (current()) setDeviceStatus(status);
    } catch {
      if (current()) { setPermissionFailed(true); setDeviceStatus(null); }
    }
  }, []);

  const load = useCallback(() => {
    const scope = lifecycle.current;
    if (!scope.active || preferenceWritePending.current) return;
    const owner = scope.generation;
    const request = ++scope.readSequence;
    const current = () => scope.active && owner === scope.generation && request === scope.readSequence;
    void recheckPermission();
    setError('');
    if (!signedIn) {
      setPrefs(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    getApiClient()
      .getNotificationPreferences()
      .then((result) => { if (current()) setPrefs(result); })
      .catch((e) => { if (current()) setError(errorMessage(e)); })
      .finally(() => { if (current()) setLoading(false); });
  }, [recheckPermission, signedIn]);

  useEffect(() => { void load(); }, [load]);

  const toggle = useCallback(
    async (channel: Channel) => {
      const scope = lifecycle.current;
      if (!signedIn || !scope.active || !prefs || loading || preferenceWritePending.current) return;
      preferenceWritePending.current = true;
      const owner = scope.generation;
      const current = () => scope.active && owner === scope.generation;
      setError('');
      const next = !prefs[channel];
      const previous = prefs;
      setPrefs({ ...prefs, [channel]: next });
      setBusyChannel(channel);
      try {
        const saved = await getApiClient().updateNotificationPreferences({ channels: { [channel]: next } });
        if (!current()) return;
        setPrefs(saved);
        toast('success', t('notificationSettings.channelSaved').replace('{channel}', t(`notificationSettings.${channel}`)).replace('{state}', t(next ? 'notificationSettings.on' : 'notificationSettings.off')));
      } catch (e) {
        if (!current()) return;
        setPrefs(previous); // revert — never show a state the server rejected
        setError(errorMessage(e));
        toast('error', t('notificationSettings.saveFailed'));
      } finally {
        if (current()) {
          preferenceWritePending.current = false;
          setBusyChannel(null);
        }
      }
    },
    [prefs, loading, signedIn, t],
  );

  const applyQuiet = useCallback(
    async (start: string | null, end: string | null) => {
      const scope = lifecycle.current;
      if (!signedIn || !scope.active || !prefs || loading || preferenceWritePending.current) return;
      preferenceWritePending.current = true;
      const owner = scope.generation;
      const current = () => scope.active && owner === scope.generation;
      setError('');
      setSavingQuiet(true);
      const previous = prefs;
      setPrefs((p) => (p ? { ...p, quietStart: start, quietEnd: end } : p));
      try {
        const saved = await getApiClient().updateNotificationPreferences({ quietStart: start, quietEnd: end });
        if (!current()) return;
        setPrefs(saved);
        setQuietOpen(false);
        toast('success', start ? t('notificationSettings.quietSaved') : t('notificationSettings.quietDisabled'));
      } catch (e) {
        if (!current()) return;
        setPrefs(previous);
        setError(errorMessage(e));
        toast('error', t('notificationSettings.quietSaveFailed'));
      } finally {
        if (current()) {
          preferenceWritePending.current = false;
          setSavingQuiet(false);
        }
      }
    },
    [prefs, loading, signedIn, t],
  );

  const deviceGranted = !permissionFailed && (deviceStatus ?? permissionStatus) === Notifications.PermissionStatus.GRANTED;
  const quietLabel = loading ? t('profile.loading') : !prefs ? t('profile.unavailable') : prefs.quietStart && prefs.quietEnd ? `${prefs.quietStart} – ${prefs.quietEnd}` : t('notificationSettings.quietOff');
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingBottom: bottomPad + 24 }]}
    >
       <ScreenHeader title={t('notifications.title')} onBack={() => navigation.goBack()} />

      {/* Device permission first: it gates everything else. */}
      <Text style={styles.section} accessibilityRole="header">{t('notificationSettings.devicePermission')}</Text>
      <Text style={styles.hint}>
        {t('notificationSettings.permissionIntro')}
      </Text>
      <SettingsGroup>
        <SettingsRow
          icon="bell"
          title={t('notificationSettings.allow')}
          description={
            permissionFailed ? t('notificationSettings.permissionUnknown') : deviceGranted
              ? t('notificationSettings.deviceGranted')
              : deviceStatus === Notifications.PermissionStatus.DENIED
                ? t('notificationSettings.deviceBlocked')
                : t('notificationSettings.deviceUndecided')
          }
          value={permissionFailed ? t('profile.unavailable') : deviceGranted ? t('notificationSettings.allowed') : deviceStatus === Notifications.PermissionStatus.DENIED ? t('notificationSettings.blocked') : t('notificationSettings.ask')}
          interaction="action"
          testID="notif-device-permission"
          onPress={() => {
            if (deviceGranted || deviceStatus === Notifications.PermissionStatus.DENIED) {
              // Blocked/undetermined-but-denied states can only change in system settings.
              void Linking.openSettings().catch(() => toast('error', t('notificationSettings.permissionFailed')));
              return;
            }
            const scope = lifecycle.current;
            if (!scope.active) return;
            const owner = scope.generation;
            const request = ++scope.permissionSequence;
            const current = () => scope.active && owner === scope.generation && request === scope.permissionSequence;
            void requestPermission().then((status) => {
              if (!current()) return;
              setDeviceStatus(status);
              setPermissionFailed(false);
            }).catch(() => {
              if (!current()) return;
              setPermissionFailed(true);
              toast('error', t('notificationSettings.permissionFailed'));
            });
          }}
          hint={t('notificationSettings.permissionHint')}
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">{t('notificationSettings.channels')}</Text>
      {loading ? (
        <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.6, heightPx: 16 }, { kind: 'text', widthRatio: 0.6, heightPx: 16 }]} />
      ) : error && !prefs ? (
        <EmptyStateView kind="offline" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} onCTA={load} />
      ) : prefs ? (
        <SettingsGroup>
          {CHANNELS.map((c) => (
            <SettingsRow
              key={c.key}
              icon={c.key === 'push' ? 'bell' : c.key === 'sms' ? 'message-square' : 'mail'}
              title={t(`notificationSettings.${c.key}`)}
              description={t(`notificationSettings.${c.key}Description`)}
              value={prefs[c.key] ? t('notificationSettings.on') : t('notificationSettings.off')}
              interaction="switch"
              checked={prefs[c.key]}
              disabled={Boolean(busyChannel) || savingQuiet}
              onPress={() => void toggle(c.key)}
              hint={t('notificationSettings.channelHint').replace('{channel}', t(`notificationSettings.${c.key}`)).replace('{state}', t(prefs[c.key] ? 'notificationSettings.off' : 'notificationSettings.on'))}
              testID={`notif-${c.key}`}
            />
          ))}
        </SettingsGroup>
      ) : (
        <Text style={styles.hint}>{t('notificationSettings.signIn')}</Text>
      )}

      {busyChannel || savingQuiet ? <Text style={styles.hint} accessibilityLiveRegion="polite">{t('notificationSettings.saving')}</Text> : null}
      {error && prefs ? <Text style={[type.caption, { color: colors.statusError }]} accessibilityRole="alert">{error}</Text> : null}

      <Text style={styles.section} accessibilityRole="header">{t('notificationSettings.quietHours')}</Text>
      <Text style={styles.hint}>{t('notificationSettings.quietDescription')}</Text>
      <SettingsGroup>
        <SettingsRow
          icon="moon"
          title={t('notificationSettings.quietTitle')}
          value={quietLabel}
          interaction="selection"
          disabled={!prefs || loading || savingQuiet || Boolean(busyChannel)}
          onPress={() => setQuietOpen(true)}
          hint={t('notificationSettings.quietDescription')}
          testID="notif-quiet-hours"
        />
      </SettingsGroup>

      <View style={styles.actions}>
          <AppButton
            title={t('notificationSettings.recheck')}
            variant="ghost"
            onPress={() => void recheckPermission()}
          />
        </View>

      <DialogModal
        visible={quietOpen}
        loading={savingQuiet}
        title={t('notificationSettings.quietTitle')}
        body={t('notificationSettings.quietBody')}
        onClose={() => setQuietOpen(false)}
        actions={QUIET_PRESETS.map((p) => ({
          label: t(`notificationSettings.${p.key}`),
          kind: (prefs?.quietStart === p.start && prefs?.quietEnd === p.end ? 'primary' : 'secondary') as 'primary' | 'secondary',
          onPress: () => applyQuiet(p.start, p.end),
        }))}
      />
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised },
    content: { padding: 16, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    section: { ...type.caption, color: colors.textMuted, fontWeight: '700', marginTop: 20, marginBottom: 4 },
    hint: { ...type.body, color: colors.textMuted, marginBottom: 4 },
    actions: { marginTop: 20 },
  });
}
