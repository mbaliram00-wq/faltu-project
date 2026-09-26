/**
 * SettingsScreen — Phase 8.
 * Security surfaces: credentials (passkeys), sessions, login history.
 * Moved from ProfileScreen per audit decision.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { getApiClient } from '../infrastructure/apiClient';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { AppButton } from '../components/AppButton';
import { EmptyStateView } from '../components/EmptyStateView';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { maxContentWidth } from '../theme/adaptive';

const SECURITY_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'heading', widthRatio: 0.5, heightPx: 24 },
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
  { kind: 'button', widthRatio: 0.4, heightPx: 44 },
];

export function SettingsScreen() {
  const { colors, radius, space } = useTheme();
  const navigation = useNavigation();
  const { token, setToken } = useAuth();
  const [credentials, setCredentials] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loginEvents, setLoginEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [statusIsError, setStatusIsError] = useState(false);
  const [securityError, setSecurityError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [prefs, setPrefs] = useState<{ push: boolean; sms: boolean; email: boolean; quietStart: string | null; quietEnd: string | null } | null>(null);
  const [prefsLoading, setPrefsLoading] = useState(false);
  const [prefsError, setPrefsError] = useState('');

  const api = useBuyerApi();

  const setStatusMsg = useCallback((msg: string, isError = false) => {
    setStatus(msg);
    setStatusIsError(isError);
  }, []);

  const loadPrefs = useCallback(() => {
    setPrefsLoading(true);
    setPrefsError('');
    getApiClient().getNotificationPreferences()
      .then(setPrefs)
      .catch((e) => setPrefsError(errorMessage(e)))
      .finally(() => setPrefsLoading(false));
  }, []);

  useEffect(() => { loadPrefs(); }, [loadPrefs]);

  const loadSecurity = useCallback(async () => {
    setLoading(true);
    setSecurityError('');
    const results = await Promise.allSettled([
      api.listCredentials(),
      api.listSessions(),
      api.loginHistory(),
    ]);
    const [creds, sess, events] = results;
    if (creds.status === 'fulfilled') setCredentials(creds.value);
    if (sess.status === 'fulfilled') setSessions(sess.value);
    if (events.status === 'fulfilled') setLoginEvents(events.value);
    const failed = results.find((r) => r.status === 'rejected');
    if (failed && failed.status === 'rejected') setSecurityError(errorMessage(failed.reason));
    setLoading(false);
  }, [api]);

  useEffect(() => { void loadSecurity(); }, [loadSecurity]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([loadSecurity(), Promise.resolve(loadPrefs())]).finally(() => setRefreshing(false));
  }, [loadSecurity, loadPrefs]);

  const revokeSession = useCallback(
    async (sessionId: string) => {
      try {
        await api.revokeSession(sessionId);
        setSessions((prev) => prev.map((x) => x.sessionId === sessionId ? { ...x, revoked: true } : x));
        toast('info', 'Session revoked');
      } catch (e) {
        toast('error', 'Failed to revoke session');
        setStatusMsg(errorMessage(e), true);
      }
    },
    [api, setStatusMsg],
  );

  const confirmRevoke = useCallback((sessionId: string) => {
    Alert.alert('Revoke session?', 'That device will need to sign in again.', [
      { text: 'Revoke', style: 'destructive', onPress: () => void revokeSession(sessionId) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [revokeSession]);

  const deleteCredential = useCallback(
    async (credentialId: string) => {
      Alert.alert('Delete passkey?', 'This cannot be undone.', [
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteCredential(credentialId);
              setCredentials((prev) => prev.filter((x) => x.credentialId !== credentialId));
              toast('info', 'Passkey deleted');
            } catch (e) {
              toast('error', 'Failed to delete passkey');
              setStatusMsg(errorMessage(e), true);
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [api, setStatusMsg],
  );

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);

  const togglePref = useCallback(
    async (channel: 'push' | 'sms' | 'email') => {
      if (!prefs) return;
      const previous = prefs;
      const next = !prefs[channel];
      setPrefs({ ...prefs, [channel]: next });
      try {
        await getApiClient().updateNotificationPreferences({ channels: { [channel]: next } });
      } catch (e) {
        setPrefs(previous); // revert
        toast('error', 'Failed to update preference');
        setStatusMsg(errorMessage(e), true);
      }
    },
    [prefs, setStatusMsg],
  );

  const hasSecurityData = credentials.length > 0 || sessions.length > 0 || loginEvents.length > 0;

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad }}
    >
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Feather name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Settings</Text>
        <AppButton title="Help" variant="ghost" onPress={() => navigation.navigate('help' as never)} />
      </View>
      {status ? (
        <Text
          style={[type.caption, styles.status, { color: statusIsError ? colors.statusError : colors.statusSuccess }]}
          accessibilityLiveRegion="polite"
        >
          {status}
        </Text>
      ) : null}

      <Text style={styles.section} accessibilityRole="header">Developer</Text>
      <TextInput
        style={[styles.input, { minHeight: 60 }]}
        multiline
        value={token}
        onChangeText={setToken}
        placeholder="JWT from pnpm mint-token…"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="JWT authentication token"
      />

      {/* Notification Preferences */}
      <Text style={styles.section} accessibilityRole="header">Notifications</Text>
      {prefsLoading ? (
        <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.6, heightPx: 16 }]} />
      ) : prefs ? (
        <View style={[styles.card, { borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space.sm }]}>
          <View style={{ flex: 1, gap: 10 }}>
            {(['push', 'sms', 'email'] as const).map((ch) => (
              <View key={ch} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={styles.mono}>{ch.toUpperCase()}</Text>
                <TouchableOpacity
                  onPress={() => void togglePref(ch)}
                  style={[styles.toggle, prefs[ch] && { backgroundColor: colors.accent, borderColor: colors.accent }]}
                  accessibilityLabel={`${ch} notifications`}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: prefs[ch] }}
                >
                  <Feather name={prefs[ch] ? 'check' : 'x'} size={16} color={prefs[ch] ? colors.textOnAccent : colors.textMuted} />
                </TouchableOpacity>
              </View>
            ))}
            {prefs.quietStart && prefs.quietEnd && (
              <Text style={styles.muted}>Quiet hours: {prefs.quietStart} – {prefs.quietEnd}</Text>
            )}
          </View>
        </View>
      ) : prefsError ? (
        <EmptyStateView kind="offline" onCTA={loadPrefs} />
      ) : (
        <Text style={styles.muted}>Sign in to manage notification preferences</Text>
      )}

      {loading && !hasSecurityData ? <SkeletonView blocks={SECURITY_SKELETON_BLOCKS} /> : null}

      {!loading && securityError && !hasSecurityData ? (
        <EmptyStateView kind="offline" onCTA={() => void loadSecurity()} />
      ) : null}

      {!loading && !securityError && !hasSecurityData ? (
        <Text style={styles.muted}>No passkeys, sessions or login history.</Text>
      ) : null}

      {/* Passkeys */}
      {credentials.length > 0 && (
        <>
          <Text style={styles.section} accessibilityRole="header">Passkeys ({credentials.length})</Text>
          {credentials.map((c) => (
            <View key={c.credentialId} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{c.credentialId.slice(0, 12)}…</Text>
                <Text style={styles.muted}>{c.createdAt ? new Date(c.createdAt).toLocaleDateString() : 'Unknown'}</Text>
              </View>
              <TouchableOpacity
                onPress={() => void deleteCredential(c.credentialId)}
                accessibilityLabel="Delete passkey"
                accessibilityRole="button"
                style={styles.iconBtn}
              >
                <Feather name="trash-2" size={16} color={colors.danger} />
              </TouchableOpacity>
            </View>
          ))}
        </>
      )}

      {/* Sessions */}
      {sessions.length > 0 && (
        <>
          <Text style={styles.section} accessibilityRole="header">Active Sessions ({sessions.filter((s) => !s.revoked).length})</Text>
          {sessions.map((s) => (
            <View key={s.sessionId} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{String(s.sessionId).slice(0, 16)}…</Text>
                <Text style={styles.muted}>
                  {s.createdAt ? new Date(s.createdAt).toLocaleString() : 'Unknown'}
                  {s.userAgent ? ` · ${String(s.userAgent).slice(0, 40)}` : ''}
                  {s.revoked ? ' · revoked' : ''}
                </Text>
              </View>
              {!s.revoked && (
                <AppButton title="Revoke" variant="danger" onPress={() => confirmRevoke(String(s.sessionId))} />
              )}
            </View>
          ))}
        </>
      )}

      {/* Login history */}
      {loginEvents.length > 0 && (
        <>
          <Text style={styles.section} accessibilityRole="header">Login History</Text>
          {loginEvents.map((ev, i) => (
            <View key={i} style={styles.card}>
              <Text style={styles.mono}>{ev.event ?? 'LOGIN'}</Text>
              <Text style={styles.muted}>
                {ev.createdAt ? new Date(ev.createdAt).toLocaleString() : 'Unknown'}
                {ev.ip ? ` · ${ev.ip}` : ''}
              </Text>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
    backBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
    title: { ...type.title, color: colors.text },
    section: { ...type.section, marginTop: 16, marginBottom: 8, color: colors.text },
    input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8, fontSize: 13, color: colors.text, backgroundColor: colors.surface },
    card: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    mono: { fontWeight: '600', color: colors.text, fontSize: 13 },
    muted: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    status: { marginBottom: 8 },
    toggle: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, borderRadius: 22, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
    iconBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
  });
}
