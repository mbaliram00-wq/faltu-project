/**
 * NotificationSettingsScreen — where notifications are controlled.
 *
 * Two separate things, deliberately not conflated:
 * 1. App preference (server) — which channels Faltu may use.
 * 2. Device permission (OS) — whether the OS lets the app show anything.
 * A channel can be on while the OS blocks everything; both must be legible.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, Linking } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { errorMessage } from '../hooks/useBuyerApi';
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
const QUIET_PRESETS: { label: string; start: string | null; end: string | null }[] = [
  { label: 'Off', start: null, end: null },
  { label: '10 PM – 7 AM', start: '22:00', end: '07:00' },
  { label: '1 PM – 4 PM', start: '13:00', end: '16:00' },
];

export function NotificationSettingsScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { permissionStatus, requestPermission } = useNotifications();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deviceStatus, setDeviceStatus] = useState<Notifications.PermissionStatus | null>(null);
  const [quietOpen, setQuietOpen] = useState(false);
  const [busyChannel, setBusyChannel] = useState<Channel | null>(null);
  const [savingQuiet, setSavingQuiet] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    getApiClient()
      .getNotificationPreferences()
      .then(setPrefs)
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false));
    void readDevicePermissionStatus().then(setDeviceStatus);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const toggle = useCallback(
    async (channel: Channel) => {
      if (!prefs || busyChannel) return;
      const next = !prefs[channel];
      const previous = prefs;
      setPrefs({ ...prefs, [channel]: next });
      setBusyChannel(channel);
      try {
        const saved = await getApiClient().updateNotificationPreferences({ channels: { [channel]: next } });
        setPrefs(saved);
        toast('success', next ? `${channel.toUpperCase()} on` : `${channel.toUpperCase()} off`);
      } catch (e) {
        setPrefs(previous); // revert — never show a state the server rejected
        setError(errorMessage(e));
        toast('error', 'Could not save — reverted');
      } finally {
        setBusyChannel(null);
      }
    },
    [prefs, busyChannel],
  );

  const applyQuiet = useCallback(
    async (start: string | null, end: string | null) => {
      setSavingQuiet(true);
      const previous = prefs;
      setPrefs((p) => (p ? { ...p, quietStart: start, quietEnd: end } : p));
      try {
        const saved = await getApiClient().updateNotificationPreferences({ quietStart: start, quietEnd: end });
        setPrefs(saved);
        setQuietOpen(false);
        toast('success', start ? 'Quiet hours saved' : 'Quiet hours off');
      } catch (e) {
        setPrefs(previous);
        setError(errorMessage(e));
        toast('error', 'Could not save quiet hours');
      } finally {
        setSavingQuiet(false);
      }
    },
    [prefs],
  );

  const deviceGranted = (deviceStatus ?? permissionStatus) === Notifications.PermissionStatus.GRANTED;
  const quietLabel = prefs?.quietStart && prefs?.quietEnd ? `${prefs.quietStart} – ${prefs.quietEnd}` : 'Off';
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingBottom: bottomPad + 24 }]}
    >
      <ScreenHeader title="Notifications" onBack={() => navigation.goBack()} />

      {/* Device permission first: it gates everything else. */}
      <Text style={styles.section} accessibilityRole="header">Device permission</Text>
      <Text style={styles.hint}>
        The operating system controls whether Faltu can show notifications at all. Channel choices
        below only apply when this is allowed.
      </Text>
      <SettingsGroup>
        <SettingsRow
          icon="bell"
          title="Allow notifications"
          description={
            deviceGranted
              ? 'This device can show notifications.'
              : deviceStatus === Notifications.PermissionStatus.DENIED
                ? 'Blocked for this device — Android will not show alerts.'
                : 'Not decided yet.'
          }
          value={deviceGranted ? 'Allowed' : deviceStatus === Notifications.PermissionStatus.DENIED ? 'Blocked' : 'Ask'}
          interaction="action"
          testID="notif-device-permission"
          onPress={() => {
            if (deviceGranted || deviceStatus === Notifications.PermissionStatus.DENIED) {
              // Blocked/undetermined-but-denied states can only change in system settings.
              void Linking.openSettings();
              return;
            }
            void requestPermission().then((status) => setDeviceStatus(status));
          }}
          hint="Opens Android notification settings, or asks for permission"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">Channels</Text>
      {loading ? (
        <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.6, heightPx: 16 }, { kind: 'text', widthRatio: 0.6, heightPx: 16 }]} />
      ) : error && !prefs ? (
        <EmptyStateView kind="offline" onCTA={load} />
      ) : prefs ? (
        <SettingsGroup>
          {CHANNELS.map((c) => (
            <SettingsRow
              key={c.key}
              icon={c.key === 'push' ? 'bell' : c.key === 'sms' ? 'message-square' : 'mail'}
              title={c.label}
              description={c.description}
              value={prefs[c.key] ? 'On' : 'Off'}
              interaction="switch"
              checked={prefs[c.key]}
              disabled={busyChannel === c.key}
              onPress={() => void toggle(c.key)}
              hint={`Turns ${c.label} notifications ${prefs[c.key] ? 'off' : 'on'}`}
              testID={`notif-${c.key}`}
            />
          ))}
        </SettingsGroup>
      ) : (
        <Text style={styles.hint}>Sign in to manage notification channels.</Text>
      )}

      {error && prefs ? <Text style={[type.caption, { color: colors.statusError }]}>{error}</Text> : null}

      <Text style={styles.section} accessibilityRole="header">Quiet hours</Text>
      <Text style={styles.hint}>No notifications are sent between these times.</Text>
      <SettingsGroup>
        <SettingsRow
          icon="moon"
          title="Quiet hours"
          value={quietLabel}
          interaction="selection"
          disabled={!prefs || savingQuiet}
          onPress={() => setQuietOpen(true)}
          hint="Choose when Faltu stays quiet"
          testID="notif-quiet-hours"
        />
      </SettingsGroup>

      {prefs ? (
        <View style={styles.actions}>
          <AppButton
            title="Re-check device permission"
            variant="ghost"
            onPress={() => void readDevicePermissionStatus().then(setDeviceStatus)}
          />
        </View>
      ) : null}

      <DialogModal
        visible={quietOpen}
        title="Quiet hours"
        body="Pick a window. Faltu holds non-urgent notifications until it ends."
        onClose={() => setQuietOpen(false)}
        actions={QUIET_PRESETS.map((p) => ({
          label: p.label,
          kind: (prefs?.quietStart === p.start ? 'primary' : 'secondary') as 'primary' | 'secondary',
          onPress: () => void applyQuiet(p.start, p.end),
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
