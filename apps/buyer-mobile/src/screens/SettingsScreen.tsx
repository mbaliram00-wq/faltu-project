/**
 * SettingsScreen — Phase 8.
 * Security surfaces: credentials (passkeys), sessions, login history.
 * Moved from ProfileScreen per audit decision.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  Alert,
  Button,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { getApiClient } from '../infrastructure/apiClient';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { useBottomChrome } from '../hooks/useBottomChrome';

const SECURITY_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'heading', widthRatio: 0.5, heightPx: 24 },
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
  { kind: 'button', widthRatio: 0.4, heightPx: 44 },
];

export function SettingsScreen() {
  const { colors } = useTheme();
  const { token, setToken } = useAuth();
  const [credentials, setCredentials] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loginEvents, setLoginEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [prefs, setPrefs] = useState<{ push: boolean; sms: boolean; email: boolean; quietStart: string | null; quietEnd: string | null } | null>(null);
  const [prefsLoading, setPrefsLoading] = useState(false);

  const api = useBuyerApi();

  // Load notification preferences on mount
  useEffect(() => {
    setPrefsLoading(true);
    getApiClient().getNotificationPreferences()
      .then(setPrefs)
      .catch(() => {})
      .finally(() => setPrefsLoading(false));
  }, []);

  const loadSecurity = useCallback(async () => {
    setLoading(true);
    try {
      const [creds, sess, events] = await Promise.all([
        api.listCredentials().catch(() => []),
        api.listSessions().catch(() => []),
        api.loginHistory().catch(() => []),
      ]);
      setCredentials(creds);
      setSessions(sess);
      setLoginEvents(events);
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadSecurity().finally(() => setRefreshing(false));
  }, [loadSecurity]);

  const revokeSession = useCallback(
    async (sessionId: string) => {
      try {
        await api.revokeSession(sessionId);
        setSessions((prev) => prev.map((x) => x.sessionId === sessionId ? { ...x, revoked: true } : x));
        toast('info', 'Session revoked');
      } catch (e) {
        toast('error', 'Failed to revoke session');
        setStatus(errorMessage(e));
      }
    },
    [api],
  );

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
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [api],
  );

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);

  const togglePref = useCallback(
    async (channel: 'push' | 'sms' | 'email') => {
      if (!prefs) return;
      const updated = { ...prefs, channels: { ...prefs, [channel]: !prefs[channel] } };
      setPrefs(updated);
      try {
        await getApiClient().updateNotificationPreferences({ channels: { [channel]: !prefs[channel] } });
      } catch (e) {
        setPrefs(prefs); // revert
        toast('error', 'Failed to update preference');
      }
    },
    [prefs],
  );

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad }}
    >
      <Text style={styles.title}>Settings</Text>
      <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>

      <Text style={styles.section}>Developer</Text>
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
      <Text style={styles.section}>Notifications</Text>
      {prefsLoading ? (
        <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.6, heightPx: 16 }]} />
      ) : prefs ? (
        <View style={styles.card}>
          <View style={{ flex: 1, gap: 10 }}>
            {(['push', 'sms', 'email'] as const).map((ch) => (
              <View key={ch} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={styles.mono}>{ch.toUpperCase()}</Text>
                <TouchableOpacity
                  onPress={() => void togglePref(ch)}
                  style={[styles.toggle, prefs[ch] && styles.toggleOn]}
                  accessibilityLabel={`${ch} notifications`}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: prefs[ch] }}
                >
                  <Feather name={prefs[ch] ? 'check' : 'x'} size={14} color={prefs[ch] ? colors.textOnAccent : colors.textMuted} />
                </TouchableOpacity>
              </View>
            ))}
            {prefs.quietStart && prefs.quietEnd && (
              <Text style={styles.muted}>Quiet hours: {prefs.quietStart} – {prefs.quietEnd}</Text>
            )}
          </View>
        </View>
      ) : (
        <Text style={styles.muted}>Sign in to manage notification preferences</Text>
      )}

      {!loading && credentials.length === 0 && sessions.length === 0 && loginEvents.length === 0 ? (
        <Button title="Load security data" onPress={() => void loadSecurity()} />
      ) : loading && credentials.length === 0 ? (
        <SkeletonView blocks={SECURITY_SKELETON_BLOCKS} />
      ) : null}

      {/* Passkeys */}
      {credentials.length > 0 && (
        <>
          <Text style={styles.section}>Passkeys ({credentials.length})</Text>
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
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={{ padding: 8 }}
              >
                <Feather name="trash-2" size={16} color={colors.danger} />
              </TouchableOpacity>
            </View>
          ))}
        </>
      )}

      {/* Sessions */}
      {sessions.filter((s) => !s.revoked).length > 0 && (
        <>
          <Text style={styles.section}>Active Sessions ({sessions.filter((s) => !s.revoked).length})</Text>
          {sessions.map((s) => (
            <View key={s.sessionId} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{String(s.sessionId).slice(0, 16)}…</Text>
                <Text style={styles.muted}>
                  {s.createdAt ? new Date(s.createdAt).toLocaleString() : 'Unknown'}
                  {s.userAgent ? ` · ${String(s.userAgent).slice(0, 40)}` : ''}
                </Text>
              </View>
              {!s.revoked && (
                <Button
                  title="Revoke"
                  color={colors.danger}
                  onPress={() => void revokeSession(String(s.sessionId))}
                />
              )}
            </View>
          ))}
        </>
      )}

      {/* Login history */}
      {loginEvents.length > 0 && (
        <>
          <Text style={styles.section}>Login History</Text>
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
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: 12 },
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: colors.text },
    label: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 4 },
    input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8, fontSize: 13, color: colors.text, backgroundColor: colors.surface },
    card: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    mono: { fontWeight: '600', color: colors.text, fontSize: 13 },
    muted: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    status: { color: colors.statusSuccess, fontSize: 12, marginBottom: 8 },
    toggle: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
    toggleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
  });
}
